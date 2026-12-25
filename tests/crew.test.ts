// Teams with the real queue, on a stand-in store (electron/crew.ts).
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { Item, ThreadMeta } from '../shared/types';

// A data folder of its own, named before the modules read it.
const data = path.join(process.env.KRYPT_TEST_TMP ?? '.', 'crew');
process.env.KRYPT_TEST_DATA = data;
const crew = await import('../electron/crew');
const guard = await import('../electron/guard');
const kipwork = await import('../electron/kipwork');
const queue = await import('../electron/queue');

const threads = new Map<string, ThreadMeta>();
const items = new Map<string, Item[]>();
const running = new Set<string>();
const cancelled: string[] = [];
const notices: string[] = [];
const modes: string[] = [];
let refuses = false;
let mail = false;
let made: Array<Record<string, unknown>> = [];
let teamSettled: string[] = [];
let n = 0;
type AnyTool = (a?: Record<string, unknown>) => Promise<string>;

const thread = (id: string, o: Partial<ThreadMeta> = {}): ThreadMeta => {
  const t = { id, title: id, projectId: 'p', provider: 'a', model: 'm', mode: 'default', createdAt: n++, updatedAt: 0, ...o } as ThreadMeta;
  threads.set(id, t);
  items.set(id, []);
  return t;
};
const mate = (id: string, o: Partial<ThreadMeta> = {}): ThreadMeta => thread(id, { crew: { lead: 'lead0000', task: `task of ${id}`, status: 'working', at: 1 }, ...o } as Partial<ThreadMeta>);
const push = (tid: string, it: Record<string, unknown>): void => void items.get(tid)!.push({ id: `i${n++}`, ...it } as unknown as Item);
const write = (tid: string, text: string, machine = false): void => {
  running.add(tid);
  push(tid, { kind: 'user', text, at: 0, ...(machine ? { machine } : {}) });
};
/** The person writes: main calls heard after the message went. */
const person = (tid: string, text: string): void => {
  write(tid, text);
  crew.heard(tid);
};
const end = (tid: string, how: 'done' | 'failed' | 'waiting', text = '', error?: string): ReturnType<typeof crew.announce> => {
  if (text) push(tid, { kind: 'text', text });
  push(tid, { kind: 'result', ok: how === 'done', costUsd: 0, durationMs: 0, turns: 1, error });
  crew.onTurn(tid, how);
  const a = crew.announce(tid, how === 'done');
  running.delete(tid);
  queue.onIdle(tid);
  return a;
};
const idle = (): Promise<void> => new Promise((r) => setTimeout(r, 300));
const got = (tid: string): string[] => items.get(tid)!.flatMap((i) => (i.kind === 'user' && i.machine ? [i.text] : []));
const tools = (tid: string): Record<string, AnyTool> => {
  const out: Record<string, AnyTool> = {};
  const sdk = {
    tool: (name: string, _d: string, _s: unknown, cb: (a: unknown) => Promise<{ content: Array<{ text: string }> }>) => (out[name] = async (a = {}) => (await cb(a)).content[0].text),
    createSdkMcpServer: () => ({}),
  };
  crew.sdkServer(sdk as never, tid);
  return out;
};

beforeEach(() => {
  for (const c of [threads, items, running]) c.clear();
  cancelled.length = notices.length = modes.length = 0;
  refuses = mail = false;
  made = [];
  teamSettled = [];
  const store = {
    id: () => `id${String(++n).padStart(8, '0')}`,
    settings: () => ({ emptyRetry: true, kipReports: false }),
    settingsFor: () => ({ threadMail: mail }),
    provider: (id: string) => ({ id, name: id, kind: id === 'agent' ? 'acp' : 'claude', enabled: true }),
    project: () => undefined,
    thread: (t: string) => threads.get(t),
    threads: () => [...threads.values()],
    items: (t: string) => items.get(t) ?? [],
    updateThread: (t: string, p: Partial<ThreadMeta>) => Object.assign(threads.get(t)!, p),
  };
  (globalThis as { __fake?: unknown }).__fake = {
    './store': store,
    './automations': { fence: (s: string) => `<<<${s}>>>`, teamSettled: (t: string) => void teamSettled.push(t) },
    './bus': { notice: (_t: string, _l: string, x: string) => void notices.push(x), titleFrom: (s: string) => s.slice(0, 48) },
    './overview': { agentName: (t: ThreadMeta) => `${t.provider}`, stateOf: () => ({ status: 'working', line: '' }) },
    './runner': { cancelWait: (t: string) => void cancelled.push(t) },
    './kip': {
      RANK: ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions'],
      pickAgent: (provider: string, model: string) => ({ provider, model }),
      aiList: () => ['- Beta (agent program)', '- Zeta (agent program) · OUT until Fri'],
    },
  };
  const deps = { isRunning: (t: string) => running.has(t), interrupt: async (t: string) => void running.delete(t) };
  guard.init({ ...deps, send: async () => undefined, onCheckpoint: () => undefined, held: () => false });
  queue.init({ ...deps, send: async (tid, text, _a, machine) => write(tid, text, machine), steer: async () => undefined, unsettle: async () => undefined });
  crew.init({
    ...deps,
    newThread: async (_lead, o) => {
      made.push(o);
      return thread(`mate${String(made.length).padStart(4, '0')}`, { provider: o.provider, model: o.model, mode: o.mode, worktree: o.share });
    },
    tell: (tid, text) => queue.submit(tid, text, [], 'queue', true),
    setMode: async (tid, mode) => {
      modes.push(`${tid} ${mode}`);
      if (refuses) throw new Error('no');
      const t = threads.get(tid)!;
      t.mode = mode;
      if (t.agent) t.agent.mode = 'read-only';
    },
    log: () => undefined,
  });
  thread('lead0000');
  person('lead0000', 'Do it');
  running.clear();
});
after(() => crew.shutdown());

test('after a restart a cut-off teammate has failed, and one that waits goes on', () => {
  mate('mate0001');
  mate('mate0002');
  mate('mate0003', { wait: { until: Date.now() + 1000, why: 'usage limit', n: 1 } });
  crew.recover();
  assert.deepEqual(['mate0001', 'mate0002', 'mate0003'].map((t) => threads.get(t)!.crew!.status), ['failed', 'failed', 'working']);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /2 teammates worked: "mate0001", "mate0002"/);
  assert.equal(got('lead0000').length, 0, 'the lead is not woken');
});

test('a teammate at its limit stays at work, its lead hears it once, and gets the answer in the end', () => {
  const t = mate('mate0001', { wait: { until: Date.now() + 3 * 3600_000, why: 'usage limit', n: 1 } });
  assert.deepEqual(end('mate0001', 'waiting'), { as: 'quiet' });
  assert.equal(t.crew!.status, 'working');
  assert.match(got('lead0000')[0], /hit a limit \(usage limit\).*Do not do its task yourself/);
  end('lead0000', 'done', 'Told the person.');
  end('mate0001', 'waiting');
  assert.equal(got('lead0000').length, 1);
  t.wait = undefined;
  write('mate0001', 'The limit has reset.', true);
  end('mate0001', 'done', 'FINISHED WORK');
  assert.equal(t.crew!.status, 'done');
  assert.match(got('lead0000')[1], /finished the task[\s\S]*FINISHED WORK/);
});

test('a short wait is nobody\'s news, and a failed task says why', () => {
  mate('mate0001', { wait: { until: Date.now() + 60_000, why: 'usage limit', n: 1 } });
  end('mate0001', 'waiting');
  assert.equal(got('lead0000').length, 0);
  mate('mate0002');
  write('mate0002', 'task');
  end('mate0002', 'failed', '', 'Not signed in');
  assert.match(got('lead0000')[0], /stopped before it finished[\s\S]*Why it stopped: Not signed in/);
  mate('mate0003');
  crew.halted('mate0003');
  write('mate0003', 'task');
  end('mate0003', 'failed');
  end('lead0000', 'done', 'ok');
  assert.match(threads.get('lead0000')!.queue![0].text, /the person stopped it/);
});

test('the seventh answer in a row is held, and goes in with the person\'s next message', async () => {
  for (let i = 1; i <= 7; i++) {
    mate(`mate000${i}`);
    end(`mate000${i}`, 'done', `answer ${i}`);
    if (running.has('lead0000')) end('lead0000', 'done', 'ok');
  }
  await idle();
  assert.equal(got('lead0000').length, 6);
  const lead = threads.get('lead0000')!;
  assert.equal(lead.queuePaused, true);
  assert.match(lead.queue![0].text, /answer 7/);
  assert.equal(notices.length, 1);
  assert.deepEqual(teamSettled, ['lead0000'], 'a run with nothing left to wait for ends');
  person('lead0000', 'Carry on');
  end('lead0000', 'done', 'Going on.');
  await idle();
  assert.match(got('lead0000')[6], /answer 7/);
  assert.equal(lead.queue, undefined);
});

test('a held answer does not hold what waits ahead of it', async () => {
  const lead = threads.get('lead0000')!;
  write('lead0000', 'Your teammate "x" (1) finished', true);
  for (let i = 1; i <= 6; i++) {
    mate(`mate000${i}`);
    end(`mate000${i}`, 'done', `answer ${i}`);
  }
  assert.equal(lead.queue!.length, 6);
  assert.equal(lead.queuePaused, undefined);
  for (let i = 0; i < 5; i++) {
    end('lead0000', 'done', 'ok');
    await idle();
  }
  assert.match(got('lead0000').at(-1)!, /answer 5/);
  end('lead0000', 'done', 'ok');
  assert.equal(crew.busy('lead0000'), false);
  await idle();
  assert.equal(running.has('lead0000'), false);
  assert.equal(lead.queuePaused, true);
  queue.resume('lead0000');
  await idle();
  assert.match(got('lead0000').at(-1)!, /answer 6/, 'Send next lets it in');
});

test('a stopped lead stays stopped until the person writes', async () => {
  mate('mate0001');
  mate('mate0002');
  crew.halted('lead0000');
  assert.equal(crew.busy('lead0000'), false);
  end('mate0001', 'done', 'answer 1');
  end('mate0002', 'done', 'answer 2');
  await idle();
  assert.equal(got('lead0000').length, 0);
  assert.equal(threads.get('lead0000')!.queue!.length, 2);
  person('lead0000', 'Go on');
  end('lead0000', 'done', 'ok');
  await idle();
  end('lead0000', 'done', 'ok');
  await idle();
  assert.deepEqual(got('lead0000').map((x) => /answer \d/.exec(x)![0]), ['answer 1', 'answer 2']);
});

test('the person\'s own words in a paused queue still wait for Send next', async () => {
  const lead = threads.get('lead0000')!;
  lead.queue = [{ id: 'q', text: 'and the docs', at: 0 }];
  lead.queuePaused = true;
  mate('mate0001');
  end('mate0001', 'done', 'answer 1');
  assert.equal(running.has('lead0000'), false, 'it does not go around the queue');
  person('lead0000', 'Try again');
  end('lead0000', 'done', 'ok');
  await idle();
  assert.equal(lead.queue!.length, 2);
  assert.equal(lead.queuePaused, true);
});

test('an answer for a lead that waits for its own limit does not end that wait', () => {
  const lead = threads.get('lead0000')!;
  lead.wait = { until: Date.now() + 3600_000, why: 'usage limit', n: 1 };
  mate('mate0001');
  end('mate0001', 'done', 'answer 1');
  assert.equal(running.has('lead0000'), false);
  assert.match(lead.queue![0].text, /answer 1/);
  assert.equal(notices.length, 0);
});

test('a lead\'s failed turn is announced also with teammates out', () => {
  mate('mate0001');
  write('lead0000', 'go');
  assert.deepEqual(end('lead0000', 'done', 'handed out'), { as: 'quiet' });
  write('lead0000', 'go');
  assert.deepEqual(end('lead0000', 'failed', '', 'overloaded'), { as: 'own' });
});

test('a teammate works in the lead\'s folder and never in a freer mode', async () => {
  const lead = threads.get('lead0000')!;
  Object.assign(lead, { provider: 'agent', mode: 'auto', worktree: { path: 'C:/wt/a', branch: 'krypt/a' }, agent: { mode: 'read-only', modes: [{ id: 'read-only', name: 'Read-only', description: 'Requires approval to edit files' }, { id: 'full-access', name: 'Full access' }], options: [] } });
  const said = await tools('lead0000').delegate({ task: 'review my change' });
  assert.deepEqual(made[0].share, lead.worktree);
  assert.equal(made[0].worktree, false);
  assert.equal(made[0].mode, 'default');
  assert.match(said, /in your folder/);
  assert.match(await tools('lead0000').team(), /Beta \(agent program\)[\s\S]*Zeta/);
  await tools('lead0000').delegate({ task: 'another', worktree: true });
  assert.equal(made[1].share, undefined);
  assert.equal(made[1].worktree, true);
  await crew.reassign('mate0001', 'zeta');
  assert.deepEqual(made[2].share, lead.worktree);
  assert.deepEqual(cancelled, ['mate0001']);
});

test('a stopped teammate does not wake up at its reset, and a message to a waiting one waits too', async () => {
  const t = mate('mate0001', { wait: { until: Date.now() + 3600_000, why: 'usage limit', n: 1 } });
  assert.match(await tools('lead0000').message_teammate({ thread: 'mate0001', message: 'also the tests' }), /hit a limit/);
  assert.equal(running.has('mate0001'), false);
  assert.equal(t.queue!.length, 1);
  assert.match(await tools('lead0000').delegate({ to: 'mate0001', task: 'x' }), /Could not hand it over: "mate0001" hit a limit/);
  await crew.stop('mate0001');
  assert.deepEqual(cancelled, ['mate0001']);
});

test('a long answer keeps its end and says how much is missing', () => {
  mate('mate0001');
  end('mate0001', 'done', `${'x'.repeat(9000)}IMPORTANT TAIL`);
  assert.match(got('lead0000')[0], /The first 3,014 characters are left out: ask this teammate[\s\S]*IMPORTANT TAIL/);
});

test('a job task that leads a team settles once its held answers can no longer wake it', async () => {
  threads.get('lead0000')!.title = 'lead';
  thread('kip', { projectId: 'kip' });
  kipwork.init({ capped: () => null, kipThread: () => threads.get('kip')!, changed: () => undefined, busy: (t) => crew.busy(t), log: () => undefined });
  const j = kipwork.openJob('Ship', undefined);
  kipwork.addTask(j, { tid: 'lead0000', title: 'lead', agent: 'A', status: 'working' });
  kipwork.started(j, true);
  mate('mate0001');
  write('lead0000', 'go');
  end('lead0000', 'done', 'Handed out.');
  kipwork.onTurn('lead0000', 'done');
  assert.equal(j.status, 'working');
  crew.halted('lead0000');
  assert.equal(j.status, 'done');
  assert.equal(j.tasks[0].status, 'failed');
  assert.equal(j.tasks[0].why, 'the person stopped it');
});

const limit = (o: object = {}): ThreadMeta['wait'] => ({ until: Date.now() + 3600_000, why: 'usage limit', n: 1, ...o });

test('a lead\'s message kept for a waiting teammate goes in after the person\'s own', async () => {
  const t = mate('mate0001', { wait: limit() });
  await tools('lead0000').message_teammate({ thread: 'mate0001', message: 'also the tests' });
  t.wait = undefined;
  person('mate0001', 'Go on now');
  end('mate0001', 'done', 'first part');
  assert.equal(t.crew!.status, 'working', 'the lead\'s message is on its way');
  await idle();
  assert.match(got('mate0001')[0], /also the tests/);
  end('mate0001', 'done', 'tests too');
  assert.equal(t.crew!.status, 'done');
});

test('another model picked during a wait: nobody waits for it, and its answer still comes once it goes on', async () => {
  const t = mate('mate0001', { wait: limit() });
  write('lead0000', 'go');
  assert.deepEqual(end('lead0000', 'done', 'handed out'), { as: 'quiet' });
  t.wait!.moved = true;
  assert.equal(crew.busy('lead0000'), false);
  crew.onTurn('mate0001', 'failed', 'Another model was picked for it');
  assert.match(got('lead0000')[0], /picked another model for it\. It goes on when they press Carry on/);
  assert.deepEqual(end('lead0000', 'done', 'It waits for you.'), { as: 'own' });
  crew.recover();
  assert.equal(t.crew!.status, 'working', 'also after a restart');
  t.wait = undefined;
  write('mate0001', 'Carry on', true);
  end('mate0001', 'done', 'FINISHED');
  assert.match(got('lead0000')[1], /finished the task[\s\S]*FINISHED/);
});

test('the person stops a teammate that waited for their press: its lead hears that no answer comes', () => {
  const t = mate('mate0001', { wait: limit({ moved: true }) });
  t.wait = undefined;
  crew.onTurn('mate0001', 'failed', 'the person stopped it');
  assert.equal(t.crew!.status, 'failed');
  assert.match(got('lead0000')[0], /Why it stopped: the person stopped it/);
});

test('a message to a teammate or a lead whose wait has no timer is a turn at once', async () => {
  const t = mate('mate0001', { wait: limit() });
  await tools('lead0000').message_teammate({ thread: 'mate0001', message: 'one' });
  t.wait = limit({ moved: true });
  assert.match(await tools('lead0000').message_teammate({ thread: 'mate0001', message: 'two' }), /^Sent to/);
  assert.match(got('mate0001')[0], /two/);
  t.wait = undefined;
  end('mate0001', 'done', 'ok');
  await idle();
  assert.match(got('mate0001')[1], /one/, 'what was kept during the wait follows');
  end('lead0000', 'done', 'ok');
  mate('mate0002');
  threads.get('lead0000')!.wait = limit({ moved: true });
  end('mate0002', 'done', 'answer 2');
  assert.match(got('lead0000').at(-1)!, /answer 2/);
});

test('a teammate from before is brought down to the lead\'s mode, or gets no work', async () => {
  const t = mate('mate0001', { mode: 'bypassPermissions' });
  t.crew!.status = 'done';
  assert.match(await tools('lead0000').delegate({ to: 'mate0001', task: 'more' }), /it was changed to Ask first/);
  assert.equal(t.mode, 'default');
  // An agent program: its own mode counts, also when the thread's looks strict enough.
  const a = mate('mate0002', { provider: 'agent', agent: { mode: 'full-access', modes: [{ id: 'read-only', name: 'Read-only', description: 'Requires approval to edit files' }, { id: 'full-access', name: 'Full access' }], options: [] } });
  assert.match(await tools('lead0000').message_teammate({ thread: 'mate0002', message: 'x' }), /it was changed to Ask first/);
  assert.equal(a.agent!.mode, 'read-only');
  const n0 = modes.length;
  await tools('lead0000').message_teammate({ thread: 'mate0002', message: 'y' });
  assert.equal(modes.length, n0, 'one that fits is left alone');
  const f = mate('mate0003', { mode: 'auto' });
  f.crew!.status = 'failed';
  refuses = true;
  assert.match(await tools('lead0000').delegate({ to: 'mate0003', task: 'x' }), /Could not hand it over: "mate0003" works in a freer mode/);
  assert.match(await tools('lead0000').message_teammate({ thread: 'mate0003', message: 'x' }), /Not sent: "mate0003" works in a freer mode/);
  await crew.resume('mate0003');
  assert.match(notices.at(-1)!, /^Not resumed: /);
  assert.equal(f.crew!.status, 'failed');
  assert.equal(running.has('mate0003'), false);
});

test('mail: the answer comes back also when the turn before had failed, or its first reply was empty', async () => {
  mail = true;
  thread('other000');
  write('other000', 'earlier');
  end('other000', 'failed', '', 'overloaded');
  await tools('lead0000').write_to_thread({ thread: 'other000', message: 'which port?' });
  end('other000', 'done');
  assert.equal(got('lead0000').length, 0);
  write('other000', 'Your last reply came back empty. Please continue with the task.', true);
  end('other000', 'done', 'Port 3000.');
  assert.match(got('lead0000')[0], /^Answer from thread "other000"[\s\S]*Port 3000\./);
});

test('mail to a thread that waits for a limit does not end the wait', async () => {
  mail = true;
  const t = mate('mate0001', { wait: limit() });
  thread('other000');
  assert.match(await tools('other000').write_to_thread({ thread: 'mate0001', message: 'which port?' }), /hit a limit and carries on .* Your message goes in after that\. Its answer comes back/);
  assert.equal(running.has('mate0001'), false);
  t.wait!.moved = true;
  assert.match(await tools('other000').write_to_thread({ thread: 'mate0001', message: 'FYI', reply: false }), /waits for the person to press Carry on/);
  assert.equal(running.has('mate0001'), false);
  t.queue!.pop();
  t.wait = undefined;
  t.queuePaused = undefined;
  write('mate0001', 'The usage limit that stopped you has reset.', true);
  end('mate0001', 'done', 'FINISHED');
  await idle();
  end('mate0001', 'done', 'Port 3000.');
  assert.match(got('lead0000')[0], /FINISHED/, 'the lead gets the answer to its task');
  assert.match(got('other000')[0], /Port 3000\./);
});

test('stopping a job stops the lead\'s team, and a press starts the lead again', async () => {
  const t = mate('mate0001');
  write('mate0001', 'task');
  await crew.haltTeam('lead0000');
  assert.equal(t.crew!.status, 'stopped');
  assert.equal(running.has('mate0001'), false);
  assert.deepEqual(cancelled, ['mate0001']);
  mate('mate0002');
  assert.equal(crew.busy('lead0000'), false, 'stopped by the person');
  crew.cleared('lead0000');
  assert.equal(crew.busy('lead0000'), true);
});

test('after a restart the leads nothing carries on are named', () => {
  thread('lead0002', { wait: limit() });
  thread('lead0003');
  mate('mate0001');
  mate('mate0002', { crew: { lead: 'lead0002', task: 't', status: 'working', at: 1 } });
  mate('mate0003', { crew: { lead: 'lead0003', task: 't', status: 'working', at: 1 } });
  mate('mate0004', { crew: { lead: 'lead0003', task: 't', status: 'working', at: 1 }, wait: limit() });
  crew.recover();
  assert.deepEqual(crew.cutLeads(), ['lead0000'], 'not one that waits, nor one with a teammate that goes on');
});
