// node bench/agents/check.mjs <agent id> [--command=] [--args=<json>] [--env=<json>] [--model=] [--url=] [--port=9801] [--minutes=8]
//
// Puts one real AI through what the app promises for every AI, in a hidden copy of the app (npm run build first) on an
// empty data folder: codex, opencode, gemini, copilot, qwen, grok, antigravity, ollama, lmstudio, free, claude...
// It uses that AI's own sign-in, plan or free models. Approvals are answered yes. Every check looks at files or at the
// thread, never at what the AI says it did, except where the answer is the point. Exit 1 when one fails.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const opt = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d;
const PID = process.argv[2];
const PORT = Number(opt('port', 9801));
const END = Date.now() + Number(opt('minutes', 8)) * 60_000;
const TURN = Number(opt('turn', 150)) * 1000;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), `krypt-check-${PID}-`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = JSON.stringify;

const dir = path.join(TMP, 'shop');
fs.mkdirSync(path.join(dir, 'registry'), { recursive: true });
fs.writeFileSync(path.join(dir, 'commands.js'), "export const commands = {\n  hello: () => 'hello',\n  bye: () => 'bye',\n};\n");
fs.writeFileSync(path.join(dir, 'registry', 'ORDER.md'), '1. hello\n2. bye\n');
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
git('init', '-q');
git('config', 'core.autocrlf', 'false');
git('add', '-A');
git('-c', 'user.name=check', '-c', 'user.email=check@localhost', 'commit', '-qm', 'start');
const data = path.join(TMP, 'data');
fs.mkdirSync(path.join(data, 'data'), { recursive: true });
const home = path.join(TMP, 'home');
fs.writeFileSync(path.join(data, 'data', 'index.json'), q({ projects: [{ id: 'shop', name: 'shop', path: dir, createdAt: 1 }], threads: [], settings: { onboarded: true, suggestNext: false, homeDir: home } }));

const env = { ...process.env, KRYPT_STAY_HIDDEN: '1', KRYPT_LEARN_WAIT: '3600000' };
for (const k of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|CLAUDECODE|CLAUDE_CODE_|ANTHROPIC_|CLAUDE_CONFIG_DIR|CLAUDE_EFFORT)/.test(k)) delete env[k];
Object.assign(env, JSON.parse(opt('env', '{}')));
const app = spawn(createRequire(path.join(ROOT, 'package.json'))('electron'), ['.', `--user-data-dir=${data}`, '--hidden', `--remote-debugging-port=${PORT}`], { cwd: ROOT, env, stdio: 'ignore' });
async function K(body) {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((x) => x.type === 'page' && /index\.html/.test(x.url) && !x.url.includes('#'));
  if (!t) throw new Error('the window is not there yet');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no connection')); });
  const m = await new Promise((r, j) => { setTimeout(() => j(new Error('the app gave no answer')), 180_000).unref(); ws.onmessage = (e) => r(JSON.parse(e.data)); ws.send(q({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async()=>{const K=window.krypt;${body}})()`, awaitPromise: true, returnByValue: true } })); });
  ws.close();
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description?.slice(0, 400) ?? 'failed');
  return m.result.result.value;
}
const file = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
const items = (id) => K(`return (await K.loadThread(${q(id)})).items`);
const said = (it) => it.filter((i) => i.kind === 'text').at(-1)?.text ?? '';
const newThread = () => K(`const t=await K.createThread('shop'); await K.setAuto(t.id,false); const e=await K.setProvider(t.id,${q(PID)},${q(opt('model', PID === 'free' ? 'auto' : ''))}); if(e) throw new Error(e); return t.id`);
/** One message to its end. `yes`: what to answer when it asks to do something. */
async function say(id, text, yes = true) {
  const from = (await items(id)).length;
  await K(`await K.send(${q(id)},${q(text)}); return 1`);
  const t0 = Date.now();
  for (;;) {
    await sleep(700);
    const v = await K(`const v=await K.loadThread(${q(id)}); return {run:!!v.running, items:v.items.slice(${from})}`);
    for (const a of v.items.filter((i) => i.status === 'pending')) {
      if (a.kind === 'approval') await K(`await K.decide(${q(id)},${q(a.id)},{kind:'approval',allow:${yes}}); return 1`);
      if (a.kind === 'question') await K(`await K.decide(${q(id)},${q(a.id)},{kind:'question',answers:${q(Object.fromEntries(a.questions.map((x) => [x.question, 'Do what you think is right.'])))}}); return 1`);
    }
    if (v.items.some((i) => i.kind === 'signin' && i.status === 'pending')) { await K(`await K.interrupt(${q(id)}); return 1`).catch(() => {}); throw new Error('needs a sign-in: the app shows its sign-in card'); }
    const end = v.items.find((i) => i.kind === 'result');
    if (end && !v.run) {
      if (!end.ok) throw new Error(end.error || v.items.filter((i) => i.kind === 'notice').at(-1)?.text || 'the turn failed');
      return v.items;
    }
    const bad = v.items.find((i) => i.kind === 'notice' && i.level === 'error');
    if (bad && !v.run) throw new Error(bad.text);
    if (Date.now() - t0 > TURN || Date.now() > END) {
      await K(`await K.interrupt(${q(id)}); return 1`).catch(() => {});
      throw new Error(`no end after ${Math.round((Date.now() - t0) / 1000)} s; last: ${q(v.items.slice(-2)).slice(0, 300)}`);
    }
  }
}

const rows = [];
async function check(name, run) {
  const t0 = Date.now();
  let r;
  try { r = await run(); } catch (e) { r = { ok: false, why: e.message }; }
  if (r === true || r === false) r = { ok: r };
  rows.push({ name, ...r, seconds: Math.round((Date.now() - t0) / 1000) });
  console.log(`${r.ok === null ? '----' : r.ok ? 'PASS' : 'FAIL'} ${PID}: ${name}${r.why ? `: ${String(r.why).slice(0, 500)}` : ''} (${rows.at(-1).seconds} s)`);
  return r.ok;
}

let code = 0;
try {
  for (let i = 0; ; i++) { try { if (await K('return !!(await K.boot())')) break; } catch (e) { if (i > 80) throw e; } await sleep(500); }
  const over = { enabled: true, ...(opt('command') ? { command: opt('command') } : {}), ...(opt('args') ? { args: JSON.parse(opt('args')) } : {}), ...(opt('url') ? { baseUrl: opt('url') } : {}), ...(opt('model') && !opt('command') ? { models: [opt('model')] } : {}) };
  const kind = await K(`const p=(await K.boot()).providers.find(p=>p.id===${q(PID)}); if(!p) throw new Error('no AI called ${PID}'); if(p.id!=='claude'&&p.id!=='free') await K.saveProvider({...p,...${q(over)}}); if(p.id==='free'){const r=await K.free.check('kilo'); if(!r.ok) throw new Error(r.message)} await K.saveSettings({claudeOut:p.id!=='claude', defaultProvider:p.id, defaultModel:${q(opt('model', PID === 'free' ? 'auto' : ''))}}); return p.kind`);
  let a, turns, edit;
  let going = true;
  if (kind === 'acp') going = await check('it starts, and Test says so', async () => { const r = await K(`return await K.testAgent(${q(PID)})`); return { ok: r.ok, why: r.message }; });
  if (going)
    going = await check('it changes a file', async () => {
      a = await newThread();
      turns = await say(a, 'The code word is violet otter. Add a command "wave" to commands.js that returns "wave". Change only that file, then stop.');
      edit = turns.find((i) => i.kind === 'result');
      return { ok: /wave/.test(file('commands.js')), why: /wave/.test(file('commands.js')) ? '' : said(turns) };
    });
  if (going) {
    await check('its steps show in the thread', () => ({ ok: turns.some((i) => i.kind === 'tool' && i.status !== 'running') }));
    await check('it remembers the thread', async () => { const it = await say(a, 'What was the code word? One line, no tools.'); return { ok: /violet otter/i.test(said(it)), why: said(it) }; });
    await check('rewind puts the files back', async () => {
      const it = await say(a, 'Create a file extra.txt that contains the word extra, then stop.');
      if (!file('extra.txt')) return { ok: false, why: `it never made the file: ${said(it)}` };
      const r = await K(`return await K.rewind(${q(a)},${q(it.find((i) => i.kind === 'user').id)},'both')`);
      return { ok: r.ok && !file('extra.txt') && /wave/.test(file('commands.js')), why: r.message };
    });
    await check('a fork knows what was said', async () => { const f = await K(`return await K.fork(${q(a)},${q(edit.id)})`); if (!f.meta) return { ok: false, why: f.error }; const it = await say(f.meta.id, 'What was the code word? One line, no tools.'); return { ok: /violet otter/i.test(said(it)), why: said(it) }; });
    await check('a side chat changes nothing', async () => { const s = await K(`return await K.side(${q(a)})`); if (!s.meta) return { ok: null, why: s.error }; const it = await say(s.meta.id, 'Write the file side.txt with the word side. If you may not, say so in one line.').catch((e) => [{ kind: 'text', text: e.message }]); return { ok: !file('side.txt'), why: said(it).slice(0, 160) }; });
    await check('it looks things up in the Brain, without asking', async () => {
      await K("await K.brain.create('Deploy port',{project:'shop'},'The deploy server listens on port 4417.'); return 1");
      const it = await say(await newThread(), 'Which port does our deploy server use? Look in the Brain with the brain tool. One line.');
      return { ok: /4417/.test(said(it)) && !it.some((i) => i.kind === 'approval'), why: it.some((i) => i.kind === 'approval') ? 'it asked first' : said(it) };
    });
    await check('a lesson taught to another AI is followed', async () => {
      const note = await K("return (await K.brain.view()).notes.find(n=>n.title==='Deploy port').folder");
      const lesson = '---\nlesson: aaaa1111\nwhen: adding a new command to commands.js\nlearned-from: You put it right\n---\n\n1. Add the command to `commands.js`.\n2. Give it the next number in `registry/ORDER.md`, like `3. thanks`.\n3. Create `voice/<name>.txt` with only the word it returns, in capitals.\n';
      fs.writeFileSync(path.join(home, 'Brain', note, 'Add a command.md'), lesson);
      await sleep(1500);
      await K("await K.learn.set('aaaa1111','always'); return 1");
      git('reset', '-q', '--hard');
      git('clean', '-qfd');
      const it = await say(await newThread(), 'Add a command "sorry" to commands.js that returns "sorry".');
      const did = { command: /sorry/.test(file('commands.js')), number: /3\.\s*sorry/.test(file('registry/ORDER.md')), voice: file('voice/sorry.txt').trim() === 'SORRY' };
      return { ok: Object.values(did).every(Boolean), why: Object.values(did).every(Boolean) ? '' : `${q(did)} ${said(it).slice(0, 200)}` };
    });
  }
} catch (e) {
  console.error(e.message);
  code = 1;
} finally {
  if (rows.some((r) => r.ok === false)) code = 1;
  console.log(`${PID}: ${rows.filter((r) => r.ok).length} of ${rows.filter((r) => r.ok !== null).length} passed`);
  if (opt('out')) fs.writeFileSync(opt('out'), q({ at: new Date().toISOString(), ai: PID, model: opt('model', ''), rows }));
  if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } else app.kill();
  console.log(`Files: ${TMP}`);
  process.exit(code);
}
