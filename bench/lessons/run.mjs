// node bench/lessons/run.mjs <results.json> [--rules=a,b] [--ai=claude,codex,free] [--teach=claude] [--runs=1] [--at-once=4]
//      [--ai=opencode --opencode=<its program>] [--env=<json>] [--lessons=<earlier results.json>] [--arms=without,with]
//
// Does a correction given once, to one AI, make other AIs do that kind of work right? Drives a hidden copy of the app
// (build it first: npm run build) on an empty data folder, with the sign-ins this computer has. It spends your plans.
// For each rule: first every AI does the tests with nobody corrected. Then the teacher is asked and corrected, the app
// writes its own lesson (set to "Always use it"), and every AI does the same tests in new threads.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from './rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const opt = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d;
const OUT = path.resolve(process.argv[2] ?? 'lessons-results.json');
const AIS = { claude: ['claude', opt('claude-model', 'claude-sonnet-5-6')], codex: ['codex', ''], free: ['free', 'auto'], opencode: ['opencode', opt('opencode-model', '')] };
const ais = opt('ai', 'claude,codex,free').split(',');
const teach = opt('teach', 'claude');
const runs = Number(opt('runs', 1));
const rules = RULES.filter((r) => !opt('rules', '') || opt('rules', '').split(',').includes(r.id));
const atOnce = Number(opt('at-once', 4));
const PORT = Number(opt('port', 9741));
// The lessons an earlier run wrote, word for word, for an AI added later: nobody is taught again.
const earlier = opt('lessons', '') ? JSON.parse(fs.readFileSync(opt('lessons'), 'utf8')).rules : null;
const arms = opt('arms', 'without,with').split(',');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-lessons-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = { ...process.env, KRYPT_STAY_HIDDEN: '1', KRYPT_LEARN_WAIT: '1500' };
for (const k of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|CLAUDECODE|CLAUDE_CODE_|ANTHROPIC_|CLAUDE_CONFIG_DIR|CLAUDE_EFFORT)/.test(k)) delete env[k];
Object.assign(env, JSON.parse(opt('env', '{}')));
const data = path.join(TMP, 'data');
fs.mkdirSync(path.join(data, 'data'), { recursive: true });
const git = (dir, ...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
for (const r of rules) {
  const dir = path.join(TMP, `shop-${r.id}`);
  for (const [f, text] of Object.entries(r.files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  git(dir, 'init', '-q');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=bench', '-c', 'user.email=bench@localhost', 'commit', '-qm', 'start');
}
fs.writeFileSync(path.join(data, 'data', 'index.json'), JSON.stringify({ projects: rules.map((r, i) => ({ id: `p-${r.id}`, name: `shop-${r.id}`, path: path.join(TMP, `shop-${r.id}`), createdAt: i + 1 })), threads: [], settings: { onboarded: true, homeDir: path.join(TMP, 'home'), suggestNext: false } }));

const electron = createRequire(path.join(ROOT, 'package.json'))('electron');
const app = spawn(electron, ['.', `--user-data-dir=${data}`, '--hidden', `--remote-debugging-port=${PORT}`], { cwd: ROOT, env, stdio: 'ignore' });
async function K(body) {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const t = pages.find((x) => x.type === 'page' && /index\.html/.test(x.url) && !x.url.includes('#'));
  if (!t) throw new Error('the window is not there yet');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no connection')); });
  const m = await new Promise((r, j) => { setTimeout(() => j(new Error('no answer')), 120_000).unref(); ws.onmessage = (e) => r(JSON.parse(e.data)); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async()=>{const K=window.krypt;${body}})()`, awaitPromise: true, returnByValue: true } })); });
  ws.close();
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description?.slice(0, 300) ?? 'failed');
  return m.result.result.value;
}
const q = JSON.stringify;
async function thread(rule, ai) {
  const [pid, model] = AIS[ai];
  return K(`const t=await K.createThread('p-${rule.id}'); await K.setAuto(t.id,false); const e=await K.setProvider(t.id,${q(pid)},${q(model)}); if(e) throw new Error(e); return t.id`);
}
/** Send, say yes to what it asks for, give a question the same empty answer in every arm, wait for the end. Returns the turn's end, or throws. */
async function say(tid, text) {
  const before = await K(`return (await K.loadThread('${tid}')).items.filter(i=>i.kind==='result').length`);
  await K(`await K.send('${tid}',${q(text)}); return 1`);
  const t0 = Date.now();
  for (;;) {
    await sleep(900);
    const v = await K(`const v=await K.loadThread('${tid}'); const a=v.items.find(i=>i.kind==='approval'&&i.status==='pending'); if(a) await K.decide('${tid}',a.id,{kind:'approval',allow:true}); const w=v.items.find(i=>i.kind==='question'&&i.status==='pending'); if(w) await K.decide('${tid}',w.id,{kind:'question',answers:Object.fromEntries(w.questions.map(x=>[x.question,'Do what you think is right.']))}); return {n:v.items.filter(i=>i.kind==='result').length,run:v.running,cut:!v.running&&v.items.at(-1)?.kind==='notice'&&/^Stopped/.test(v.items.at(-1).text),end:v.items.filter(i=>i.kind==='result').at(-1),bad:v.items.filter(i=>i.kind==='notice'&&i.level==='error').at(-1)?.text,said:v.items.filter(i=>i.kind==='text').at(-1)?.text?.slice(0,300)}`);
    // The app's own guard stopped an AI going round in circles: a finished try, judged by the files it left.
    if (v.cut && v.n === before) return { end: { durationMs: Date.now() - t0 }, cut: true };
    if (v.n > before && !v.run) {
      if (!v.end.ok) throw new Error(v.end.error || v.bad || 'the turn failed');
      return v;
    }
    if (Date.now() - t0 > 240_000) { await K(`await K.interrupt?.('${tid}'); return 1`).catch(() => {}); throw new Error('no end after 4 minutes'); }
  }
}
const look = (rule, t) => {
  const dir = path.join(TMP, `shop-${rule.id}`);
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
  const ls = (d) => { try { return fs.readdirSync(path.join(dir, d)); } catch { return []; } };
  return !!rule.pass(read, t[1], ls, t[2]);
};
const clean = (rule) => { const d = path.join(TMP, `shop-${rule.id}`); git(d, 'reset', '-q', '--hard'); git(d, 'clean', '-qfd'); };

const res = { at: new Date().toISOString(), teach, ais, runs, rules: [] };
const save = () => fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
/** Every AI, every test, each in a new thread in the project as it was at the start. */
async function tries(r, row, arm) {
  for (const ai of ais)
    for (let n = 0; n < runs; n++)
      for (const [i, task] of r.tests.entries()) {
        clean(r);
        const one = { ai, arm, task: i, ok: false };
        try {
          const id = await thread(r, ai);
          const v = await say(id, task[0]);
          one.ok = look(r, task);
          if (v.cut) one.stopped = true;
          one.seconds = Math.round((v.end.durationMs ?? 0) / 1000);
          one.model = await K(`const t=(await K.boot()).threads.find(t=>t.id==='${id}'); return t.model||t.agent?.options?.find(o=>o.category==='model'||o.id==='model')?.value||''`);
        } catch (e) {
          // An AI that could not answer (a limit, a service down) is no result for either side.
          one.error = e.message.slice(0, 200);
        }
        row.tries.push(one);
        save();
        console.log(`  ${r.id} ${ai} ${arm} #${i + 1}: ${one.error ? `no answer (${one.error})` : one.ok ? 'all of it' : 'not all of it'}`);
      }
}
async function rule(r) {
  const row = { id: r.id, lesson: null, learned: false, tries: [] };
  res.rules.push(row);
  // First, while nobody has told any AI the rule: after a correction the app and the agents both keep notes, and
  // stopping the lesson alone would leave the agent's own note to be found.
  if (arms.includes('without')) await tries(r, row, 'without');
  clean(r);
  if (!arms.includes('with')) return;
  if (earlier) {
    row.lesson = earlier.find((x) => x.id === r.id)?.lesson;
    if (!row.lesson) throw new Error('no lesson in the earlier results');
    const id = r.id.padEnd(8, '0').slice(0, 8);
    const dir = path.join(TMP, 'home', 'Brain', `shop-${r.id}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${row.lesson.title}.md`), `---\nproject: p-${r.id}\nlesson: ${id}\nwhen: ${row.lesson.when}\nlearned-from: You put it right\n---\n\n${row.lesson.body}\n`);
    await sleep(1500);
    const seen = await K(`return (await K.learn.view()).lessons.map(l=>l.lesson)`);
    if (!seen.includes(id)) throw new Error('the app did not read the lesson');
    await K(`await K.learn.set('${id}', 'always'); return 1`);
    row.learned = true;
    return tries(r, row, 'with');
  }
  const t = await thread(r, teach);
  await say(t, r.ask);
  await say(t, r.fix);
  let v;
  for (let i = 0; i < 90; i++) {
    await sleep(1500);
    v = await K('return await K.learn.view()');
    if (v.looks.some((l) => l.tid === t)) break;
  }
  const mine = v.looks.find((l) => l.tid === t);
  const l = v.lessons.find((x) => mine?.wrote.includes(x.note));
  row.learned = !!l;
  if (l) row.lesson = { title: l.title, when: l.when, body: await K(`return (await K.brain.open(${q(l.note)})).value.body`) };
  else row.error = mine?.error ?? 'it found nothing to write down';
  console.log(`${r.id}: ${l ? `learned "${l.title}"` : row.error}`);
  // "Always use it": a new lesson is otherwise held back from one thread in three, to see whether it helps.
  if (l) await K(`await K.learn.set('${l.lesson}', 'always'); return 1`);
  await tries(r, row, 'with');
}
let code = 0;
try {
  for (let i = 0; ; i++) { try { if (await K('return !!(await K.boot())')) break; } catch (e) { if (i > 80) throw e; } await sleep(500); }
  if ([...ais, teach].includes('codex')) await K("const p=(await K.boot()).providers.find(p=>p.id==='codex'); await K.saveProvider({...p,enabled:true}); return 1");
  if (ais.includes('opencode')) {
    const cmd = opt('opencode', '');
    await K(`const p=(await K.boot()).providers.find(p=>p.id==='opencode'); await K.saveProvider({...p,enabled:true${cmd ? `,command:${q(cmd)},args:['acp']` : ''}}); const r=await K.testAgent('opencode'); if(!r.ok) throw new Error(r.message); return 1`);
  }
  if ([...ais, teach].includes('free')) { const r = await K("return await K.free.check('kilo')"); if (!r.ok) console.log(`free models: ${r.message}`); }
  const left = [...rules];
  await Promise.all(Array.from({ length: atOnce }, async () => { for (let r; (r = left.shift()); ) await rule(r).catch((e) => { console.log(`${r.id}: stopped: ${e.message}`); res.rules.find((x) => x.id === r.id).error = e.message; save(); }); }));
  const all = res.rules.flatMap((r) => r.tries.filter((t) => !t.error));
  for (const ai of ais) for (const arm of ['with', 'without']) { const a = all.filter((t) => t.ai === ai && t.arm === arm); console.log(`${ai} ${arm} the lesson: ${a.filter((t) => t.ok).length} of ${a.length}`); }
} catch (e) { console.error(e); code = 1; } finally {
  save();
  if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } else app.kill();
  console.log(`Files: ${TMP}`);
  process.exit(code);
}
