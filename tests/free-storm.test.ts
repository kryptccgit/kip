import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test, { after } from 'node:test';

// The router itself, against stand-in services on this computer: nothing leaves it.
const data = path.join(process.env.KRYPT_TEST_TMP ?? '.', 'free-storm');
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


// Many threads at once on services that fail in every way seen so far, by a fixed dice: whatever happens, a person gets a
// whole answer from a model that works while there is one, never a refusal's words, and nobody asks a resting model.
let seed = 7;
const dice = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
const oneOf = <T,>(l: T[]): T => l[Math.floor(dice() * l.length)];
const plain = (res: http.ServerResponse, status: number, body: string, type = 'text/html'): void => void res.writeHead(status, { 'content-type': type }).end(body);
const pieces = (t: string): string[] => {
  const out: string[] = [];
  for (const chars = [...t]; chars.length; ) out.push(chars.splice(0, 1 + Math.floor(dice() * 40)).join(''));
  return out;
};
const words = (res: http.ServerResponse, t: string, stream: boolean, tail: unknown[] = [{ choices: [{ delta: {}, finish_reason: 'stop' }] }]): void =>
  stream ? sse(res, ...pieces(t).map((content) => ({ choices: [{ delta: { content } }] })), ...tail) : plain(res, 200, JSON.stringify({ choices: [{ message: { content: t }, finish_reason: 'stop' }] }), 'application/json');
const BAD: Record<string, (res: http.ServerResponse, stream: boolean) => void> = {
  busy: (res) => no(res, 429, 'BADWORDS rate limit'),
  day: (res) => no(res, 429, 'BADWORDS quota: 50 requests per day'),
  credit: (res) => no(res, 402, 'BADWORDS insufficient credits'),
  key: (res) => no(res, 401, 'BADWORDS invalid api key'),
  closed: (res) => no(res, 403, 'BADWORDS not for you'),
  gone: (res) => no(res, 404, 'BADWORDS model not found'),
  shape: (res) => no(res, 400, 'BADWORDS tools are not supported'),
  down: (res) => no(res, 503, 'BADWORDS overloaded'),
  page: (res) => plain(res, 502, '<html>BADWORDS</html>'),
  wifi: (res) => plain(res, 200, '<html>BADWORDS sign in</html>'),
  page404: (res) => plain(res, 404, '<html>BADWORDS</html>'),
  upstream: (res) => plain(res, 429, JSON.stringify({ error: { message: 'Provider returned error', code: 429, metadata: { raw: 'BADWORDS busy upstream' } } }), 'application/json'),
  onepiece: (res) => plain(res, 200, JSON.stringify({ error: { message: 'BADWORDS quota', code: 'insufficient_quota' } }), 'application/json'),
  noticepiece: (res) => plain(res, 200, JSON.stringify({ choices: [{ message: { content: 'BADWORDS. Your free quota is exhausted. Please recharge.' }, finish_reason: 'stop' }] }), 'application/json'),
  hangup: (res) => void res.destroy(),
  empty: (res, stream) => words(res, '', stream),
  blank: (res, stream) => words(res, ' \n ', stream),
  inside: (res, stream) => (stream ? sse(res, { error: { code: 429, message: 'BADWORDS slow down' } }) : plain(res, 200, JSON.stringify({ error: { code: 429, message: 'BADWORDS' } }), 'application/json')),
  topup: (res, stream) => words(res, 'BADWORDS. You have used up your free quota. Please top up to continue.', stream),
  aihubmix: (res, stream) => words(res, 'Sorry, to prevent abuse of free resources, accounts that have not been recharged can only try 10 times. BADWORDS', stream),
  call: (res, stream) => (stream ? call(res, 'Nothing', '{}', 'tool_calls', 'BADWORDS') : plain(res, 200, JSON.stringify({ choices: [{ message: { content: 'BADWORDS', tool_calls: [{ id: 'c', function: { name: 'Write', arguments: '{"file' } }] }, finish_reason: 'tool_calls' }] }), 'application/json')),
  cut: (res, stream) => {
    if (!stream) return plain(res, 200, '{"choices":[{"mess', 'application/json');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'BADWORDS' } }] })}\n\n`);
    setTimeout(() => res.destroy(), 2);
  },
};
const FACES = ['Done.', 'The quota check now returns 429 when the limit is reached. ', 'I fixed the balance column 🙂 and the café page. ', 'Read three files. ', 'Credits are counted per user. '];

test('a storm of failures: every request is answered by a model that works', async () => {
  for (let run = 0; run < Number(process.env.STORM ?? 60); run++) {
    const ids = ['a', 'b', 'c', 'd'];
    const mood: Record<string, string> = {};
    const srcs = ['gemini', 'aihubmix', 'requesty', 'openrouter'];
    for (const s of srcs) for (const m of ids) mood[`${s}/${m}`] = dice() < 0.8 ? oneOf(Object.keys(BAD)) : 'good';
    // One service whose models all work, so there is always somewhere to go. A whole-service rest elsewhere can't take it.
    const safe = oneOf(srcs);
    for (const m of ids) mood[`${safe}/${m}`] = oneOf(['good', 'good', 'shape']);
    mood[`${safe}/${oneOf(ids)}`] = 'good';
    const sent = new Map<string, string>();
    const broke: string[] = [];
    /** What rested before this round began: a request already on its way when a rest begins is nobody's fault. */
    let down = new Set<string>();
    await setup(Object.fromEntries(srcs.sort(() => dice() - 0.5).map((s) => [s, ids])), (a, res) => {
      const at = `${a.src}/${a.model}`;
      const stream = (a.body as { stream?: boolean }).stream === true;
      const said = JSON.stringify((a.body as { messages?: unknown }).messages);
      const n = /ASK(\d+)/.exec(said)![1];
      if (down.has(at)) broke.push(`${at} (${mood[at]}) was asked while it rested`);
      const key = `${n} ${at}`;
      sent.set(key, String(Number(sent.get(key) ?? 0) + 1));
      if (mood[at] !== 'good') return BAD[mood[at]](res, stream);
      words(res, `[${n}] ${oneOf(FACES)}${'More text. '.repeat(Math.floor(dice() * 60))}END`, stream);
    });
    const round = async (from: number): Promise<void> => {
      down = new Set(free.state().routes.filter((r) => r.until && r.until - Date.now() > 10_000).map((r) => r.id.replace(/t\d+-/, '')));
      await Promise.all(
        Array.from({ length: 6 }, async (_, i) => {
          const n = from + i;
          const stream = dice() < 0.8;
          const r = await ask({ tid: `s${run}-${i}`, stream, text: `ASK${n} please` });
          const text = stream ? [...r.text.matchAll(/"text_delta","text":("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]) as string).join('') : r.status === 200 ? (JSON.parse(r.text) as { content: Array<{ text?: string }> }).content.map((b) => b.text ?? '').join('') : '';
          const what = `run ${run} ask ${n} ${stream ? 'stream' : 'whole'}: ${r.status} ${r.model} ${JSON.stringify(mood)} ${r.text.slice(0, 300)}`;
          assert.equal(r.status, 200, what);
          assert.ok(text.startsWith(`[${n}] `) && text.endsWith('END'), what);
          assert.ok(!r.text.includes('BADWORDS') && !r.text.includes('event: error'), what);
        }),
      );
    };
    await round(100);
    await round(200);
    const first = log.length;
    await round(300);
    for (const [k, v] of sent) assert.ok(Number(v) <= 1, `run ${run}: ${k} was asked ${v} times (${mood[k.split(' ')[1]]})`);
    assert.deepEqual(broke, []);
    // By now the threads have settled: at most the ones that refuse a shape and never rest are asked again.
    assert.ok(log.length - first <= 6 * 4, `run ${run}: ${log.length - first} requests for 6 messages`);
    for (const r of free.state().routes) if (r.until) assert.ok(r.until - Date.now() <= 25 * 3_600_000, `${r.id} rests too long`);
  }
});
test('when nothing works the answer is a refusal that ends the turn or says when, never the junk', async () => {
  for (const kind of Object.keys(BAD))
    for (const stream of [true, false]) {
      await setup({ gemini: ['a', 'b'], aihubmix: ['c'] }, (_a, res) => BAD[kind](res, stream));
      const r = await ask({ stream, text: 'ASK1' });
      const what = `${kind} ${stream}: ${r.status} ${r.text.slice(0, 300)}`;
      if (['blank', 'call', 'cut'].includes(kind) && r.status === 200) continue; // nobody else to ask: it goes on as it came
      assert.ok([400, 429].includes(r.status), what);
      assert.ok(r.status === 400 || r.retry === 'false' || r.after, what);
    }
});
