import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test, { after } from 'node:test';

// The router itself, against stand-in services on this computer: nothing leaves it.
const data = path.join(process.env.KRYPT_TEST_TMP ?? '.', 'free-router');
process.env.KRYPT_TEST_DATA = data;

type Free = typeof import('../electron/free');
interface Ask {
  src: string;
  model: string;
  body: { max_tokens?: number };
}
type Reply = (a: Ask, res: http.ServerResponse) => void | Promise<void>;

let reply: Reply = () => undefined;
let log: Ask[] = [];
const service = http.createServer(async (req, res) => {
  let b = '';
  for await (const c of req) b += String(c);
  const body = JSON.parse(b) as { model: string };
  const a = { src: req.url!.split('/')[1], model: body.model, body };
  log.push(a);
  await reply(a, res);
});
const settings: Record<string, unknown> = {};
const providers: Record<string, unknown> = {};
let free: Free;
const ready = (async () => {
  (globalThis as { __fake?: unknown }).__fake = { './store': { settings: () => settings, saveSettings: (p: object) => Object.assign(settings, p), provider: (id: string) => providers[id] } };
  await new Promise<void>((r) => service.listen(0, '127.0.0.1', r));
  process.env.KRYPT_FREE_URL = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
  free = await import('../electron/free');
  const secrets = await import('../electron/secrets');
  for (const id of ['openrouter', 'free-requesty', 'free-gemini', 'free-aihubmix']) secrets.set(`key:${id}`, 'k');
  await free.init({ later: () => undefined, changed: () => undefined });
})();
after(() => {
  free.stop();
  service.close();
  service.closeAllConnections();
  fs.rmSync(data, { recursive: true, force: true });
});

const sse = (res: http.ServerResponse, ...chunks: unknown[]): void => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
  res.end('data: [DONE]\n\n');
};
const say = (res: http.ServerResponse, content = 'ok'): void => sse(res, { choices: [{ delta: { content } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] });
const call = (res: http.ServerResponse, name: string, args: string, finish = 'tool_calls', before = ''): void =>
  sse(res, ...(before ? [{ choices: [{ delta: { content: before } }] }] : []), { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: args } }] } }] }, { choices: [{ delta: {}, finish_reason: finish }] });
const no = (res: http.ServerResponse, status: number, error: string | object, headers: Record<string, string> = {}): void => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify({ error: typeof error === 'string' ? { message: error } : error }));
};
const CUT = '{"file_path":"a.ts","content":"line';

/** Fresh models for every test: what the router remembers is kept per model. */
let round = 0;
async function setup(sources: Record<string, string[]>, r: Reply): Promise<(m: string) => string> {
  await ready;
  round++;
  const at = `t${round}-`;
  settings.freeSources = Object.fromEntries(Object.entries(sources).map(([id, models]) => [id, { enabled: true, models: models.map((m) => at + m) }]));
  settings.freeOrder = Object.keys(sources);
  log = [];
  reply = (a, res) => r({ ...a, model: a.model.slice(at.length) }, res);
  return (m) => m.replace('/', `/${at}`);
}
async function ask(o: { tid?: string; model?: string; text?: string; stream?: boolean; paid?: string } = {}): Promise<{ status: number; retry: string | null; after: string | null; text: string; model: string }> {
  const res = await fetch(`${o.paid ? free.paidUrl(o.paid) : free.url()}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': o.paid ? free.paidToken(o.paid) : free.authToken(), ...(o.tid ? { 'x-krypt-thread': o.tid } : {}) },
    body: JSON.stringify({
      model: o.model ?? 'auto',
      stream: o.stream ?? true,
      max_tokens: 32_000,
      messages: [{ role: 'user', content: o.text ?? 'hi' }],
      tools: [{ name: 'Write', input_schema: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } }],
    }),
  });
  const text = await res.text();
  return { status: res.status, retry: res.headers.get('x-should-retry'), after: res.headers.get('retry-after'), text, model: (/"model":"([^"]+)"/.exec(text)?.[1] ?? '').replace(/t\d+-/, '') };
}
const asked = (): string => log.map((a) => `${a.src}/${a.model.replace(/^t\d+-/, '')}`).join(' ');
const route = (m: string) => free.state().routes.find((r) => r.model.endsWith(`-${m}`))!;

test('a thread stays on its model, and another does not move it', async () => {
  let shut = '';
  await setup({ requesty: ['a', 'b'] }, (a, res) => (a.model === shut ? no(res, 400, 'this shape is not supported') : say(res)));
  assert.equal((await ask({ tid: 'one' })).model, 'requesty/a');
  shut = 'a';
  assert.equal((await ask({ tid: 'two' })).model, 'requesty/b');
  shut = '';
  assert.equal((await ask({ tid: 'one' })).model, 'requesty/a');
  assert.equal((await ask({ tid: 'two' })).model, 'requesty/b');
  assert.equal((await ask({ tid: 'three' })).model, 'requesty/a');
});
test('new threads go to another service only when the first is busy', async () => {
  const held: Array<() => void> = [];
  await setup({ requesty: ['a'], gemini: ['b'] }, (_a, res) => void held.push(() => say(res)));
  const all = [];
  for (let i = 0; i < 4; i++) {
    all.push(ask({ tid: `load${i}` }));
    while (log.length <= i) await new Promise((r) => setTimeout(r, 5));
  }
  held.forEach((go) => go());
  assert.deepEqual((await Promise.all(all)).map((r) => r.model), ['requesty/a', 'requesty/a', 'requesty/a', 'gemini/b']);
});
test("an account's limit is asked about once, one model host's is not", async () => {
  const many = ['a', 'b', 'c', 'd'];
  const reset = Date.now() + 20 * 60_000;
  await setup({ openrouter: many, gemini: ['z'] }, (a, res) => (a.src === 'openrouter' ? no(res, 429, 'Rate limit exceeded: free-models-per-min.', { 'x-ratelimit-reset': String(reset) }) : say(res)));
  assert.equal((await ask()).model, 'gemini/z');
  assert.equal(asked(), 'openrouter/a gemini/z');
  assert.ok(Math.abs(route('d').until! - reset) < 2_000);
  await setup({ openrouter: many, gemini: ['z'] }, (a, res) => (a.src === 'openrouter' && a.model !== 'c' ? no(res, 429, 'Provider returned error') : say(res)));
  assert.equal((await ask()).model, 'openrouter/c');
  // Gemini counts per model.
  await setup({ gemini: ['a', 'b'] }, (a, res) => (a.model === 'a' ? no(res, 429, 'You exceeded your quota: requests per day') : say(res)));
  assert.equal((await ask()).model, 'gemini/b');
  const back = new Date(route('a').until!).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric' });
  assert.match(back, /^12:0[01].AM$/);
});
test('a broken tool call goes to the next model and is counted', async () => {
  for (const stream of [true, false]) {
    await setup({ requesty: ['bad', 'good'] }, (a, res) => {
      if (stream) return a.model === 'bad' ? call(res, 'Write', CUT) : call(res, 'Write', '{"file_path":"a.ts"}');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { tool_calls: [{ id: 'c', function: { name: 'Write', arguments: a.model === 'bad' ? CUT : '{"file_path":"a.ts"}' } }] }, finish_reason: 'tool_calls' }] }));
    });
    const r = await ask({ stream });
    assert.equal(r.model, 'requesty/good');
    assert.equal(r.status, 200);
    assert.match(r.text, /a\.ts/);
    assert.equal(asked(), 'requesty/bad requesty/good');
    assert.deepEqual([route('bad').served, route('bad').failed, route('bad').badCalls, route('good').badCalls], [0, 1, 1, undefined]);
  }
});
test('on the only model it is passed on as before, and still counted', async () => {
  await setup({ requesty: ['bad'] }, (_a, res) => call(res, 'Write', CUT));
  for (let i = 1; i <= 2; i++) {
    const r = await ask();
    assert.match(r.text, /"partial_json":"\{\}"/);
    assert.match(r.text, /"stop_reason":"tool_use"/);
    assert.deepEqual([route('bad').served, route('bad').failed, route('bad').badCalls, route('bad').state], [0, i, i, 'ready']);
  }
});
test('after text it can only be passed on; two of them put the model last', async () => {
  await setup({ requesty: ['bad', 'good'] }, (a, res) => (a.model === 'bad' ? call(res, 'Nothing', '{}', 'tool_calls', 'Let me see. '.repeat(30)) : say(res)));
  assert.deepEqual([(await ask({ tid: 'x' })).model, (await ask({ tid: 'x' })).model, (await ask({ tid: 'x' })).model], ['requesty/bad', 'requesty/bad', 'requesty/good']);
  assert.equal((await ask({ tid: 'y', model: free.state().routes[0].id })).model, 'requesty/bad');
});
test('a call cut by the reply cap is passed on and not held against the model', async () => {
  await setup({ requesty: ['a', 'b'] }, (_a, res) => call(res, 'Write', CUT, 'length'));
  const r = await ask();
  assert.equal(r.model, 'requesty/a');
  assert.match(r.text, /"stop_reason":"max_tokens"/);
  assert.deepEqual([route('a').served, route('a').badCalls], [1, undefined]);
});
test('a blank answer, or a stream cut inside a call, goes to the next model; a leading blank is kept', async () => {
  await setup({ requesty: ['blank', 'cut', 'good'] }, (a, res) => {
    if (a.model === 'blank') return say(res, '\n\n');
    if (a.model === 'good') return sse(res, { choices: [{ delta: { content: '\n' } }] }, { choices: [{ delta: { content: 'real' }, finish_reason: 'stop' }] });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'Write', arguments: '{"f' } }] } }] })}\n\n`);
  });
  const r = await ask();
  assert.equal(asked(), 'requesty/blank requesty/cut requesty/good');
  assert.match(r.text, /"text":"\\nreal"/);
});
test('a blank answer goes on as it came when nobody else is up', async () => {
  for (const stream of [true, false]) {
    const blank = (res: http.ServerResponse): void => {
      if (stream) return say(res, '\n\n');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '\n\n' }, finish_reason: 'stop' }] }));
    };
    await setup({ requesty: ['only'] }, (_a, res) => blank(res));
    for (let i = 1; i <= 2; i++) {
      const r = await ask({ stream });
      assert.equal(r.status, 200);
      assert.match(r.text, /"text":"\\n\\n"/);
      assert.match(r.text, /"stop_reason":"end_turn"/);
      assert.deepEqual([log.length, route('only').state, route('only').served], [i, 'ready', i]);
    }
    // The last one asked, after others that were as blank.
    await setup({ requesty: ['a', 'b'] }, (_a, res) => blank(res));
    assert.deepEqual([(await ask({ stream })).model, asked()], ['requesty/b', 'requesty/a requesty/b']);
  }
  // Nothing at all is no answer, as before.
  await setup({ requesty: ['only'] }, (_a, res) => say(res, ''));
  assert.equal((await ask()).status, 429);
});
test('why nobody answered, for the thread that asked', async () => {
  await setup({ requesty: ['a'] }, (_a, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>Sign in to the Wi-Fi</html>'));
  await ask({ tid: 'net' });
  assert.equal(free.whyNone('net'), 'no free service could be reached');
  assert.equal(free.whyNone('other'), null);
  await setup({ requesty: ['a'] }, (_a, res) => no(res, 500, 'boom'));
  await ask({ tid: 'net' });
  assert.equal(free.whyNone('net'), 'no free service gave an answer');
  await setup({ requesty: ['a'], gemini: ['b'] }, (a, res) => (a.model === 'a' ? no(res, 500, 'boom') : no(res, 429, 'requests per day')));
  await ask({ tid: 'net' });
  assert.equal(free.whyNone('net'), null);
  await setup({ requesty: ['a'] }, (_a, res) => no(res, 500, 'boom'));
  await ask({ tid: 'net' });
  await setup({ requesty: ['a'] }, (_a, res) => say(res));
  await ask({ tid: 'net' });
  assert.equal(free.whyNone('net'), null);
});
test("the person's own server: a broken call goes on as it came", async () => {
  await setup({}, (_a, res) => call(res, 'Write', CUT));
  providers.mine = { id: 'mine', name: 'Mine', kind: 'endpoint', api: 'openai', enabled: true, baseUrl: process.env.KRYPT_FREE_URL, models: ['m'] };
  const r = await ask({ paid: 'mine', model: 'm' });
  assert.equal(r.status, 200);
  assert.match(r.text, /"partial_json":"\{\}"/);
  assert.match(r.text, /"stop_reason":"tool_use"/);
  reply = (_a, res) => say(res, '\n');
  assert.match((await ask({ paid: 'mine', model: 'm' })).text, /"text":"\\n"/);
});
test('an older answer does not wake a model that was refused since', async () => {
  let finish: () => void = () => undefined;
  let first = true;
  await setup({ requesty: ['a'], gemini: ['b'] }, async (a, res) => {
    if (a.model === 'b') return say(res);
    if (!first) return no(res, 429, 'You used up your 200 requests per day');
    first = false;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'long ' } }] })}\n\n`);
    await new Promise<void>((r) => (finish = r));
    res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  const one = ask({ tid: 'old' });
  while (!log.length) await new Promise((r) => setTimeout(r, 5));
  assert.equal((await ask({ tid: 'new' })).model, 'gemini/b');
  finish();
  await one;
  assert.equal(route('a').state, 'resting');
  assert.equal((await ask({ tid: 'old' })).model, 'gemini/b');
});
test('403: the key only when the service says so', async () => {
  await setup({ gemini: ['a', 'b', 'c'] }, (a, res) => (a.model === 'a' ? no(res, 403, 'Invalid API key') : a.model === 'b' ? no(res, 403, 'Input was flagged by moderation') : say(res)));
  assert.equal((await ask()).model, 'gemini/c');
  assert.equal(route('a').state, 'refused');
  assert.equal(route('b').state, 'resting');
  assert.ok(route('b').until! - Date.now() < 31 * 60_000);
  for (const status of [403, 200]) {
    await setup({ gemini: ['a', 'b'], requesty: ['c'] }, (_a, res) => void res.writeHead(status, { 'content-type': 'text/html' }).end('<html>Sign in to the Wi-Fi</html>'));
    const r = await ask();
    assert.equal(asked(), 'gemini/a requesty/c');
    assert.equal(route('b').state, 'resting');
    assert.equal(r.status, 429);
    assert.equal(r.after, '30');
    assert.match(r.text, /Could not reach any free service\. Check the internet connection\./);
    assert.doesNotMatch(r.text, /limit:/);
  }
});
test('nothing reachable, or every service failing, is not called a limit', async () => {
  await setup({ gemini: ['a', 'b'], requesty: ['c'] }, () => undefined);
  const was = process.env.KRYPT_FREE_URL;
  // A port nobody listens on any more.
  const shut = http.createServer();
  await new Promise<void>((done) => shut.listen(0, '127.0.0.1', done));
  process.env.KRYPT_FREE_URL = `http://127.0.0.1:${(shut.address() as AddressInfo).port}`;
  await new Promise((done) => shut.close(done));
  const r = await ask().finally(() => (process.env.KRYPT_FREE_URL = was));
  assert.equal(r.status, 429);
  assert.match(r.text, /Could not reach any free service/);
  // Asked once per service, not once per model.
  assert.deepEqual([route('a').failed, route('b').failed, route('b').state], [1, 0, 'resting']);
  await setup({ gemini: ['a'] }, (_a, res) => no(res, 500, 'boom'));
  assert.match((await ask()).text, /No free service gave an answer\. Google Gemini: boom\./);
  await setup({ gemini: ['a'] }, (_a, res) => no(res, 429, 'slow down', { 'retry-after': '600' }));
  const l = await ask();
  assert.match(l.text, /Free usage limit/);
  assert.equal(l.retry, 'false');
});
test('too long: only when every model says so, and in the words that make Claude Code compact', async () => {
  const long = "This model's maximum context length is 100000 tokens";
  const text = 'x'.repeat(40_000);
  await setup({ gemini: ['small', 'big'] }, (a, res) => (a.model === 'small' ? no(res, 400, long) : no(res, 429, 'Too many requests', { 'retry-after': '600' })));
  for (let i = 0; i < 2; i++) {
    const r = await ask({ text });
    assert.equal(r.status, 429);
    assert.match(r.text, /too long for the free models that are up\. One that may take it is back at/);
  }
  await setup({ openrouter: ['a', 'b'] }, (_a, res) => no(res, 400, { message: 'Provider returned error', metadata: { raw: long } }));
  for (let i = 0; i < 2; i++) {
    const r = await ask({ text });
    assert.equal(r.status, 400);
    assert.match(r.text, /prompt is too long: /);
  }
  assert.equal(log.length, 2);
});
test("a host's own trouble behind OpenRouter is not the person's key", async () => {
  await setup({ openrouter: ['a', 'b'] }, (a, res) => (a.model === 'a' ? no(res, 400, { message: 'Provider returned error', metadata: { raw: '{"error":"invalid api key"}' } }) : say(res)));
  assert.equal((await ask()).model, 'openrouter/b');
  assert.equal(route('a').state, 'ready');
});
test('a short reply cap is remembered', async () => {
  await setup({ requesty: ['a'] }, (a, res) => (a.body.max_tokens! > 8192 ? no(res, 400, 'max_tokens must be at most 8192') : say(res)));
  for (let i = 0; i < 3; i++) await ask();
  assert.equal(log.length, 4);
});

const TOPUP = 'You have used up your free quota for this model. Please top up your account at https://example.com to continue.';
test("a service's top-up notice sent as an answer is dropped, and the next model answers", async () => {
  for (const stream of [true, false]) {
    await setup({ aihubmix: ['a', 'b'] }, (a, res) => {
      if (a.model === 'b') return stream ? say(res, 'A real answer.') : void res.end(JSON.stringify({ choices: [{ message: { content: 'A real answer.' }, finish_reason: 'stop' }] }));
      if (stream) return sse(res, ...TOPUP.split(' ').map((w) => ({ choices: [{ delta: { content: `${w} ` } }] })), { choices: [{ delta: {}, finish_reason: 'stop' }] });
      res.end(JSON.stringify({ choices: [{ message: { content: TOPUP }, finish_reason: 'stop' }] }));
    });
    const tid = `topup-${stream}`;
    const r = await ask({ tid, stream });
    assert.equal(r.model, 'aihubmix/b');
    assert.ok(r.text.includes('A real answer.') && !r.text.includes('top up'));
    assert.match(route('a').note!, /^Sent a notice in place of an answer: You have used up/);
    assert.ok(route('a').until! - Date.now() > 4 * 60_000);
    log = [];
    await ask({ tid, stream });
    assert.equal(asked(), 'aihubmix/b', 'and it is not asked again');
  }
});
test('with nobody else to ask, a notice is a used-up limit and not an answer', async () => {
  await setup({ aihubmix: ['a'] }, (_a, res) => say(res, TOPUP));
  const r = await ask();
  assert.equal(r.status, 429);
  assert.match(r.text, /Free usage limit/);
});
test('an answer about paying is kept where the person asked about paying, and the same words twice are not', async () => {
  await setup({ aihubmix: ['a', 'b'] }, (a, res) => say(res, a.model === 'a' ? `${TOPUP} Ref 12` : 'b here'));
  const text = 'Write the message for users who used up their quota and need to top up.';
  assert.equal((await ask({ text })).model, 'aihubmix/a');
  assert.equal((await ask({ text })).model, 'aihubmix/b');
});
test("AIHubMix's own notice is never taken for an answer", async () => {
  const said = 'Sorry, to prevent abuse of free resources, accounts that have not been recharged can only try 10 times. You can increase the free quota after recharging; https://console.aihubmix.com/topup';
  await setup({ aihubmix: ['a', 'b'] }, (a, res) => say(res, a.model === 'a' ? said : 'b here'));
  assert.equal((await ask({ text: 'Why do you say I used up my quota and need to top up?' })).model, 'aihubmix/b');
  assert.match(route('a').note!, /^Needs a top-up\./);
});
test('words held back come out whole, before a tool call too', async () => {
  await setup({ requesty: ['a'] }, (_a, res) => call(res, 'Write', '{"file_path":"a.ts"}', 'tool_calls', 'Checking the rate limit code.'));
  const r = await ask();
  assert.ok(r.text.indexOf('Checking the rate limit code.') > 0 && r.text.indexOf('Checking') < r.text.indexOf('tool_use'));
  const long = `${'All is well with the file. '.repeat(30)}The end.`;
  await setup({ requesty: ['a'] }, (_a, res) => sse(res, ...long.match(/.{1,50}/g)!.map((content) => ({ choices: [{ delta: { content } }] })), { choices: [{ delta: {}, finish_reason: 'stop' }] }));
  const got = [...(await ask()).text.matchAll(/"text_delta","text":("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]) as string).join('');
  assert.equal(got, long);
});

// Found by a review of the whole rotation (2026-12-26): each of these stopped a thread that had somewhere to go, or lost an answer.
const json = (res: http.ServerResponse, o: object, status = 200): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(o));
test('one busy model behind a keyless service does not rest the others', async () => {
  await setup({ kilo: ['a', 'b'] }, (a, res) => (a.model === 'a' ? json(res, { error: { message: 'Provider returned error', code: 429, metadata: { raw: 'a is temporarily rate-limited upstream' } } }, 429) : say(res)));
  assert.equal((await ask()).model, 'kilo/b');
});
test('two models of one service that say different things are answering', async () => {
  await setup({ requesty: ['a', 'b'] }, (a, res) => say(res, a.model === 'a' ? 'You have used up your free quota. Please top up.' : 'Your free credits are exhausted here, so please add credits in the shop page first.'));
  assert.equal((await ask()).model, 'requesty/b');
  await setup({ openrouter: ['m-a', 'm-b'], gemini: ['c'] }, (a, res) => say(res, a.model === 'c' ? 'fine' : `Your free quota for ${(a.body as { model: string }).model} is used up. Please top up.`));
  assert.equal((await ask()).model, 'gemini/c', "the model's own name in it makes no other words");
});
test('a service that only says it is alive is left after a while', async () => {
  process.env.KRYPT_FREE_CLOCK = '0.004';
  const live: NodeJS.Timeout[] = [];
  await setup({ openrouter: ['a'], requesty: ['b'] }, (a, res) => {
    if (a.model === 'b') return say(res);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    live.push(setInterval(() => res.write(': OPENROUTER PROCESSING\n\n'), 20));
  });
  const at = Date.now();
  const r = await ask();
  live.forEach(clearInterval);
  delete process.env.KRYPT_FREE_CLOCK;
  assert.equal(r.model, 'requesty/b');
  assert.ok(Date.now() - at < 3_000);
});
test('a picture that is too big does not make long threads too long', async () => {
  await setup({ requesty: ['a'] }, (a, res) => (JSON.stringify(a.body).includes('BIGPIC') ? no(res, 413, 'Request Entity Too Large') : say(res)));
  const send = async (content: unknown): Promise<number> => (await fetch(`${free.url()}/v1/messages`, { method: 'POST', headers: { 'x-api-key': free.authToken() }, body: JSON.stringify({ model: 'auto', stream: true, max_tokens: 100, messages: [{ role: 'user', content }] }) })).status;
  assert.equal(await send([{ type: 'text', text: 'x'.repeat(20_000) }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'BIGPIC' } }]), 200);
  assert.equal(await send('x'.repeat(60_000)), 200);
});
test('a streamed request answered in one piece is read, its limits too', async () => {
  await setup({ requesty: ['a'] }, (_a, res) => json(res, { choices: [{ message: { content: 'A whole answer.' }, finish_reason: 'stop' }] }));
  assert.match((await ask()).text, /A whole answer\..*"end_turn"/s);
  await setup({ requesty: ['a'] }, (_a, res) => json(res, { choices: [{ message: { tool_calls: [{ id: 'c1', function: { name: 'Write', arguments: '{"file_path":"a"}' } }, { id: 'c2', function: { name: 'Write', arguments: '{"file_path":"b"}' } }] }, finish_reason: 'tool_calls' }] }));
  assert.equal((await ask()).text.match(/"type":"tool_use"/g)!.length, 2);
  await setup({ aihubmix: ['a', 'b'] }, (a, res) => (a.model === 'b' ? say(res) : json(res, { error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } })));
  assert.equal((await ask()).model, 'aihubmix/b');
  assert.ok(route('a').until! - Date.now() > 15 * 60_000);
  await setup({ aihubmix: ['a', 'b'] }, (a, res) => (a.model === 'b' ? say(res) : sse(res, { error: { message: 'Daily limit of free requests reached', code: 'rate_limit_exceeded' } })));
  await ask();
  assert.match(route('a').note!, /^Used up for today/);
});
test('a model that refuses the shape of a request does not stop the wait for the others', async () => {
  for (const order of [['shape', 'busy'], ['busy', 'shape']]) {
    await setup({ gemini: order }, (a, res) => (a.model === 'shape' ? no(res, 400, 'tools[3].function.parameters: unsupported schema') : no(res, 429, 'Too many requests', { 'retry-after': '600' })));
    const r = await ask();
    assert.deepEqual([r.status, r.retry], [429, 'false']);
    assert.match(r.text, /Free usage limit/);
  }
});
test('a passing 404 is no reason to drop a model for a day', async () => {
  await setup({ requesty: ['a'] }, (_a, res) => void res.writeHead(404, { 'content-type': 'text/html' }).end('<html>404</html>'));
  assert.equal((await ask()).status, 429);
  assert.ok(free.nextAwake()! - Date.now() < 60_000);
  await setup({ requesty: ['a'] }, (_a, res) => no(res, 404, 'No endpoints found for a.'));
  await ask();
  assert.equal(route('a').state, 'gone');
});

test('a usage scan is answered by the model it measures or by nobody; an embedding model is never asked', async () => {
  await setup({ requesty: ['a', 'Qwen3-Embedding-8B'], gemini: ['b'] }, (a, res) => (a.model === 'a' ? no(res, 429, 'slow down') : say(res)));
  assert.ok(!free.state().routes.some((r) => /Embedding/.test(r.id)));
  const fake = (globalThis as unknown as { __fake: Record<string, Record<string, unknown>> }).__fake['./store'];
  const model = free.state().routes.find((r) => r.id.startsWith('requesty/'))!.id;
  fake.thread = () => ({ scan: {} });
  const r = await ask({ tid: 'scan-1', model });
  assert.equal(r.status, 429);
  assert.equal(asked(), 'requesty/a');
  // A compare copy too, until its compared answer is in.
  fake.thread = () => ({ id: 'c', compare: {} });
  assert.match((await ask({ tid: 'copy', model })).text, /used up, and this thread measures that model/);
  fake.items = () => [{ kind: 'result', ok: true }];
  assert.equal((await ask({ tid: 'copy', model })).model, 'gemini/b');
  delete fake.items;
  fake.thread = () => ({});
  assert.equal((await ask({ tid: 'plain', model })).model, 'gemini/b');
  delete fake.thread;
});
test("a server that takes no user message after a tool's answer gets the words inside that answer", async () => {
  await setup({}, (a, res) => {
    const roles = (a.body as unknown as { messages: Array<{ role: string }> }).messages.map((m) => m.role).join();
    return /tool,user/.test(roles) ? no(res, 400, "Unexpected role 'user' after role 'tool'") : say(res);
  });
  providers.mistral = { id: 'mistral', name: 'Mistral', kind: 'endpoint', api: 'openai', enabled: true, baseUrl: process.env.KRYPT_FREE_URL, models: ['m'] };
  const send = () =>
    fetch(`${free.paidUrl('mistral')}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': free.paidToken('mistral') },
      body: JSON.stringify({
        model: 'm',
        stream: true,
        max_tokens: 100,
        messages: [
          { role: 'user', content: 'read it' },
          { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'the file' }, { type: 'text', text: 'and be brief' }] },
        ],
        tools: [{ name: 'Read', input_schema: { type: 'object', properties: {} } }],
      }),
    });
  const first = await send();
  assert.equal(first.status, 200);
  await first.text();
  const last = (log.at(-1)!.body as unknown as { messages: Array<{ role: string; content: string }> }).messages.at(-1)!;
  assert.deepEqual([last.role, last.content], ['tool', 'the file\n\nand be brief']);
  assert.equal(log.length, 2);
  await (await send()).text();
  assert.equal(log.length, 3, 'remembered: no second refusal');
});
