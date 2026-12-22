// Plain Claude Code against Claude Code inside Kip Agent: the same tasks, scored by a hidden check, on real Claude.
// Every run spends the signed-in plan or key. Nothing here is a mock.
//
//   node bench/run.mjs <reps> [arms] [tasks or levels]      e.g.  node bench/run.mjs 1 plain,auto easy,m03-zones
//
// Arms: plain (the SDK's bundled Claude Code, Opus), plain-sonnet (the same on Sonnet), and the Krypt arms below.
// Codex arms: codex (plain `codex exec` on its own default model and reasoning), codex@<model>[@<effort>] (the same,
// told which), krypt-codex (a Codex thread in Krypt, Auto off) and krypt-codex-auto (Auto on, its built-in tiers).
// They run on whatever Codex is signed in with, and both sides use the Codex build that came with the adapter.
// Repings arms: repings-haiku and repings-sonnet (an Opus 5.5 driver with no tools and one worker on that model, in a
// Krypt reping run; the run's check is the task's visible tests, `node --test`). Single-message tasks only: a run takes
// one task, so session tasks are skipped for them.
// A Krypt arm needs the test build running with --remote-debugging-port=9333 --inspect=9339 on a profile of its own,
// signed in to Claude (see README.md). BENCH_OUT is where task copies and results.jsonl go (default: the temp folder).
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TASKS } from './tasks.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.BENCH_OUT || path.join(os.tmpdir(), 'krypt-bench');
const REPS = Number(process.argv[2] || 1);
const ARMS = (process.argv[3] || 'plain,auto').split(',');
const PICK = (process.argv[4] || '').split(',').filter(Boolean);
const LIMIT_MS = 30 * 60_000; // per message
const CLAUDE = path.join(HERE, '..', 'node_modules', '@anthropic-ai', 'claude-agent-sdk-win32-x64', 'claude.exe');
const OPUS = 'claude-opus-5-5';
const tasks = TASKS.filter((t) => !PICK.length || PICK.includes(t.id) || PICK.includes(t.level) || PICK.includes(t.kind));

// The token presets' knobs (shared/tokenPresets.ts). Trim on and no personal MCP servers on every Krypt arm.
const BALANCED = { leanTools: true, bashOnly: true, threadSkills: 'all', compactAt: 0, prWatchWakes: 4, ownMcp: { kip: false, automations: false }, browser: true, sub: 'same' };
const SAVER = { leanTools: true, bashOnly: true, threadSkills: [], compactAt: 200_000, prWatchWakes: 2, ownMcp: { kip: false, automations: false }, browser: false, sub: 'small' };
const KRYPT = {
  balanced: { knobs: BALANCED, auto: false },
  saver: { knobs: SAVER, auto: false },
  auto: { knobs: BALANCED, auto: true },
  autosaver: { knobs: SAVER, auto: true },
  // The same with the Smallest change plugin on: compare it with autosaver.
  'autosaver-small': { knobs: SAVER, auto: true, small: true },
  // The Spend less plugins the Saver preset owns, off and on: checks helper, batch reads, cache fit.
  'savers-off': { knobs: SAVER, auto: true, extra: { checksHelper: false, lookTool: false, cacheFit: false } },
  'savers-on': { knobs: SAVER, auto: true, extra: { checksHelper: true, lookTool: true, cacheFit: true } },
};
const PLAIN = { plain: OPUS, 'plain-sonnet': 'claude-sonnet-5-5' };
const KRYPT_CODEX = { 'krypt-codex': { auto: false }, 'krypt-codex-auto': { auto: true } };
const REPINGS = { 'repings-haiku': 'claude::claude-haiku-5-5', 'repings-sonnet': 'claude::claude-sonnet-5-5' };
const REPING_ROUNDS = 6;
const isCodexArm = (a) => a === 'codex' || a.startsWith('codex@');

// Codex reports tokens and no cost. Dollars per million tokens (input, cached input, output), from Codex's own rate
// card in credits (help.openai.com/en/articles/20001106-codex-rate-card, read 2026-12-18) at 25 credits to the
// dollar, which gives the API list prices. Codex charges nothing for cache writes. A plan is billed in usage, not
// dollars: these weigh a token on one model against a token on another the way the plan does.
const GPT = [
  [/^gpt-6\.[23]-astra/, 8, 0.4, 40],
  [/^gpt-6-astra/, 10, 1, 50],
  [/^gpt-6\.[12]-sol/, 2, 0.1, 10],
  [/^gpt-6-sol/, 2, 0.2, 10],
  [/^gpt-6\.1-terra/, 1, 0.05, 5],
  [/^gpt-6-luna/, 0.1, 0.01, 0.5],
  [/^gpt-5\.6-luna/, 0.2, 0.02, 1.2],
];
const CODEX_DEFAULT = process.env.BENCH_CODEX_MODEL || 'gpt-6.3-astra'; // what `codex` picks with nothing set
function gptCost(model, r) {
  const p = GPT.find(([re]) => re.test(model));
  return p ? ((r.input || 0) * p[1] + (r.cacheRead || 0) * p[2] + (r.output || 0) * p[3]) / 1e6 : null;
}
// The Codex CLI next to the adapter Krypt starts with npx: the same build on both sides.
function codexCli() {
  if (process.env.BENCH_CODEX) return process.env.BENCH_CODEX;
  const root = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  const found = (fs.existsSync(root) ? fs.readdirSync(root) : [])
    .map((d) => path.join(root, d, 'node_modules'))
    .filter((m) => fs.existsSync(path.join(m, '@agentclientprotocol', 'codex-acp')) && fs.existsSync(path.join(m, '@openai', 'codex', 'bin', 'codex.js')))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!found.length) throw new Error('no Codex found next to codex-acp in the npx cache: start a Codex thread in Krypt once, or set BENCH_CODEX');
  return path.join(found[0], '@openai', 'codex', 'bin', 'codex.js');
}

const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k)));
const add = (a, r) => ({ input: a.input + (r.input || 0), output: a.output + (r.output || 0), cacheRead: a.cacheRead + (r.cacheRead || 0), cacheWrite: a.cacheWrite + (r.cacheWrite || 0), cost: a.cost + (r.cost || 0) });
const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
const merge = (lists) => Object.values(lists.flat().reduce((a, r) => ((a[r.model] = add(a[r.model] ?? { model: r.model, ...ZERO }, r)), (a[r.model].model = r.model), a), {}));

function copyTask(task, tag) {
  const dir = path.join(OUT, 'runs', tag);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  execFileSync(process.execPath, [path.join(HERE, 'build.mjs'), task.id, dir], { stdio: 'ignore' });
  const git = (...a) => execFileSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.invalid', ...a], { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'start');
  return dir;
}

function check(task, dir) {
  try {
    const out = execFileSync(process.execPath, [path.join(HERE, 'check.mjs'), task.id, dir], { encoding: 'utf8', timeout: 300_000 });
    return JSON.parse(out.trim().split('\n').pop());
  } catch (e) {
    return { pass: false, why: ['the check crashed: ' + String(e.message).slice(0, 200)] };
  }
}

// ── Plain Claude Code: one process per message, the later ones resuming the first one's session ──
// A resumed process reports the session's running total in modelUsage, not its own share (checked against the
// session's transcript: four messages reported $0.23, $0.31, $0.41, $0.58 and the transcript summed to $0.58),
// so the last message's figures are the run's.
function claude(dir, args) {
  return new Promise((resolve) => {
    const p = spawn(CLAUDE, args, { cwd: dir, env: cleanEnv(), windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    const kill = setTimeout(() => p.kill(), LIMIT_MS);
    p.on('close', () => {
      clearTimeout(kill);
      try {
        resolve(JSON.parse(out.trim().split('\n').pop()));
      } catch {
        resolve({ is_error: true, result: (err || out || 'no output (time limit?)').slice(0, 400) });
      }
    });
  });
}
async function runPlain(dir, task, model) {
  const t0 = Date.now();
  const calls = [];
  let session;
  let turns = 0;
  for (const prompt of task.prompts) {
    const j = await claude(dir, ['-p', prompt, '--model', model, '--output-format', 'json', '--strict-mcp-config', '--permission-mode', 'bypassPermissions', ...(session ? ['--resume', session] : [])]);
    if (j.is_error || !j.modelUsage) return { ok: false, ms: Date.now() - t0, error: String(j.result).slice(0, 300), ...(calls.at(-1) ?? []).reduce(add, ZERO), byModel: calls.at(-1) ?? [] };
    session = j.session_id;
    turns += j.num_turns ?? 0;
    calls.push(Object.entries(j.modelUsage).map(([m, u]) => ({ model: m, input: u.inputTokens, output: u.outputTokens, cacheRead: u.cacheReadInputTokens, cacheWrite: u.cacheCreationInputTokens, cost: u.costUSD })));
  }
  const byModel = calls.at(-1);
  return { ok: true, ms: Date.now() - t0, turns, ...byModel.reduce(add, ZERO), byModel, runningCost: calls.map((c) => +c.reduce(add, ZERO).cost.toFixed(4)) };
}

// ── Plain Codex: `codex exec --json`, later messages resuming the first one's thread ──
// Its sandbox is the workspace one on both sides (the Krypt thread runs in Edit freely, which Codex opens as
// Workspace access). input_tokens counts cached input too, so the fresh part is the difference.
function codex(dir, args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [codexCli(), ...args], { cwd: dir, env: Object.fromEntries(Object.entries(cleanEnv()).filter(([k]) => k !== 'CODEX_CONFIG')), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    const kill = setTimeout(() => p.kill(), LIMIT_MS);
    p.on('close', (code) => {
      clearTimeout(kill);
      const ev = out.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      resolve({ code, ev, err: err.slice(-400) });
    });
  });
}
async function runCodex(dir, task, arm) {
  const [, model, effort] = arm.split('@');
  const opts = [...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : [])];
  const t0 = Date.now();
  const use = { ...ZERO };
  let thread;
  let turns = 0;
  let seen = { in: 0, cached: 0, out: 0 };
  for (const prompt of task.prompts) {
    const r = await codex(dir, thread ? ['exec', 'resume', '--json', '--skip-git-repo-check', '-c', 'sandbox_mode="workspace-write"', ...opts, thread, prompt] : ['exec', '--json', '--skip-git-repo-check', '-s', 'workspace-write', ...opts, prompt]);
    thread = r.ev.find((e) => e.type === 'thread.started')?.thread_id ?? thread;
    const done = r.ev.filter((e) => e.type === 'turn.completed');
    for (const d of done) {
      // A resumed thread reports the whole thread's tokens so far, not this turn's: count what it added. (Until
      // 2026-12-19 these were summed as they came, which counted a session's early turns again and again; Codex's
      // own session records, ~/.codex/sessions, gave the true totals.)
      const u = d.usage || {};
      const now = { in: u.input_tokens || 0, cached: u.cached_input_tokens || 0, out: u.output_tokens || 0 };
      const grew = now.in >= seen.in && now.cached >= seen.cached && now.out >= seen.out;
      const add = grew ? { in: now.in - seen.in, cached: now.cached - seen.cached, out: now.out - seen.out } : now;
      seen = grew ? now : { in: seen.in + now.in, cached: seen.cached + now.cached, out: seen.out + now.out };
      use.input += Math.max(0, add.in - add.cached);
      use.cacheRead += add.cached;
      use.output += add.out;
    }
    turns += r.ev.filter((e) => e.type === 'item.completed').length;
    const bad = r.ev.find((e) => e.type === 'turn.failed' || e.type === 'error');
    if (!done.length || bad) return { ok: false, ms: Date.now() - t0, error: String(bad?.error?.message || bad?.message || r.err || 'no turn completed').slice(0, 300), ...use, cost: gptCost(model || CODEX_DEFAULT, use) ?? 0 };
  }
  const m = model || CODEX_DEFAULT;
  const cost = gptCost(m, use) ?? 0;
  return { ok: true, ms: Date.now() - t0, turns, ...use, cost, byModel: [{ model: m + (effort ? ':' + effort : ''), ...use, cost }] };
}

// ── Kip Agent: the test build, through its window and its main process ──
async function cdp(port, pick, expression) {
  const t = pick(await (await fetch(`http://127.0.0.1:${port}/json`)).json());
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const r = await new Promise((res) => {
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id === 1) res(m);
    };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result?.result?.value;
}
const page = (js) => cdp(9333, (ts) => ts.find((t) => t.type === 'page' && /dist\/index\.html/.test(t.url) && !/#(island|dock)/.test(t.url)), `(async () => { const K = window.krypt; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${js} })()`);
const main = (js) => cdp(9339, (ts) => ts[0], `(async () => { const R = process.mainModule.require; const E = R('electron'); ${js} })()`);

async function runKrypt(dir, task, arm) {
  const cx = KRYPT_CODEX[arm];
  const { knobs: k, auto, small = false, extra = {} } = cx ? { knobs: BALANCED, auto: cx.auto } : KRYPT[arm];
  await page(`const s = (await K.boot()).settings; await K.saveSettings({ leanTools: ${k.leanTools}, bashOnly: ${k.bashOnly}, threadSkills: ${JSON.stringify(k.threadSkills)}, compactAt: ${k.compactAt}, prWatchWakes: ${k.prWatchWakes}, ownMcp: ${JSON.stringify(k.ownMcp)}, browser: ${k.browser}, trim: true, trimTools: 'all', ownMcpThreads: false, onboarded: true, suggestNext: false, smallCode: ${small}, ...${JSON.stringify(extra)}, routing: { ...s.routing, enabled: true, autoEffort: true, effort: { small: 'low', normal: 'high', hard: 'high' }, subagentTier: '${k.sub}' } }); return 1;`);
  // The project: answer the folder dialog from main with this run's copy.
  await main(`E.dialog.__open = E.dialog.__open || E.dialog.showOpenDialog; E.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(dir)}] }); return 1;`);
  const pid = await page(`const p = await K.addProject(); return p && p.id;`);
  await main(`E.dialog.showOpenDialog = E.dialog.__open; return 1;`);
  if (!pid) return { ok: false, error: 'could not add the project' };
  const tid = await page(`const t = await K.createThread(${JSON.stringify(pid)}); await K.setProvider(t.id, ${cx ? "'codex', ''" : `'claude', '${OPUS}'`}); await K.setAuto(t.id, ${auto}); await K.setMode(t.id, '${cx ? 'acceptEdits' : 'bypassPermissions'}'); return t.id;`);
  // Edit freely opens Codex in Auto review; the plain side runs in the workspace sandbox, so put the thread there too.
  if (cx) await page(`for (let i = 0; i < 60; i++) { const a = (await K.loadThread('${tid}')).meta.agent; if (a && a.options.some((o) => o.id === 'mode')) break; await sleep(1500); } await K.setOption('${tid}', 'mode', 'workspace-write'); return 1;`);
  const t0 = Date.now();
  const routed = [];
  const asks = [];
  let last = { ok: false, error: 'nothing sent' };
  for (const prompt of task.prompts) {
    // One short evaluate per look, so no single call to the window outlives a long turn.
    const before = await page(`return (await K.loadThread('${tid}')).items.filter((i) => i.kind === 'result').length;`);
    await page(`await K.send('${tid}', ${JSON.stringify(prompt)}); return 1;`);
    const m0 = Date.now();
    let idle = 0;
    let ran = false;
    for (;;) {
      await new Promise((r) => setTimeout(r, 4000));
      const s = await page(`const v = await K.loadThread('${tid}'); const res = v.items.filter((i) => i.kind === 'result'); const ask = v.items.find((i) => (i.kind === 'approval' || i.kind === 'checkpoint') && i.status === 'pending'); const l = res[res.length - 1]; return { n: res.length, running: !!v.running, ask: ask ? { id: ask.id, kind: ask.kind, what: ask.reason || ask.title || ask.toolName || ask.text || 'an approval' } : null, ok: l ? !!l.ok : null, error: l && !l.ok ? String(l.error || '').slice(0, 300) : undefined, model: v.meta.model, effort: v.meta.effort, tier: v.meta.route && v.meta.route.tier, agent: v.meta.agent ? Object.fromEntries(v.meta.agent.options.filter((o) => ['model', 'thought_level', 'mode'].includes(o.category)).map((o) => [o.category, o.value])) : undefined };`);
      // Full access still asks where one of the app's own rules says so (a new profile asks before rm -rf). Nobody is
      // here to answer, so the run says no, the agent goes on another way, and the row counts it.
      if (s.ask) {
        if (s.ask.kind !== 'approval' || asks.length >= 5) return { tid, ms: Date.now() - t0, ok: false, error: 'stopped at: ' + s.ask.what, asks };
        asks.push(s.ask.what);
        await page(`await K.decide('${tid}', ${JSON.stringify(s.ask.id)}, { kind: 'approval', allow: false }); return 1;`);
        continue;
      }
      if (s.n > before && !s.running) {
        last = s;
        break;
      }
      // A turn the app stopped (its loop guard, say) ends with a notice and no result: don't wait out the limit.
      ran = ran || s.running;
      idle = s.running ? 0 : idle + 1;
      if (ran && idle >= 8) return { tid, ms: Date.now() - t0, ok: false, error: 'the turn stopped without a result', asks };
      if (Date.now() - m0 > LIMIT_MS) {
        await page(`await K.interrupt('${tid}'); return 1;`);
        return { tid, ms: Date.now() - t0, ok: false, error: 'time limit' };
      }
    }
    routed.push(last.agent ? `${last.agent.model}:${last.agent.thought_level ?? ''}${last.agent.mode === 'workspace-write' ? '' : ' mode ' + last.agent.mode}` : `${last.model.replace('claude-', '')}${auto ? ':' + (last.effort ?? '') : ''}`);
    if (!last.ok) break;
  }
  // The arm must have measured what it says: the thread keeps whether its prompt had the Smallest change block.
  if (!cx && !!(await page(`return (await K.loadThread('${tid}')).meta.smallCode;`)) !== small) return { tid, ms: Date.now() - t0, ok: false, error: `Smallest change was ${small ? 'off' : 'on'} in this thread` };
  const ms = Date.now() - t0;
  await new Promise((r) => setTimeout(r, 5000)); // the title call lands after the result
  const file = path.join(await main(`return E.app.getPath('userData');`), 'data', 'usage.jsonl');
  const rows = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.tid === tid) : [];
  // A Codex turn's row has tokens and no cost: price it like the plain side.
  const byModel = merge([rows.map((x) => ({ model: x.model, input: x.input, output: x.output, cacheRead: x.cacheRead, cacheWrite: x.cacheWrite, cost: x.cost || gptCost(x.model, x) || 0 }))]);
  return { tid, ms, ok: !!last.ok, error: last.error, routed, asks: asks.length ? asks : undefined, tools: await page(`const n = {}; for (const i of (await K.loadThread('${tid}')).items) if (i.kind === 'tool') n[i.name] = (n[i.name] || 0) + 1; return n;`), ...byModel.reduce(add, ZERO), byModel };
}

// ── Kip Agent, Repings: a driver briefs and judges, one worker does the work, the app carries the rounds ──
async function runRepings(dir, task, arm) {
  const k = BALANCED;
  await page(`const s = (await K.boot()).settings; await K.saveSettings({ leanTools: ${k.leanTools}, bashOnly: ${k.bashOnly}, threadSkills: ${JSON.stringify(k.threadSkills)}, compactAt: ${k.compactAt}, prWatchWakes: ${k.prWatchWakes}, ownMcp: ${JSON.stringify(k.ownMcp)}, browser: ${k.browser}, trim: true, trimTools: 'all', ownMcpThreads: false, onboarded: true, suggestNext: false, smallCode: false, routing: { ...s.routing, subagentTier: '${k.sub}' } }); return 1;`);
  await main(`E.dialog.__open = E.dialog.__open || E.dialog.showOpenDialog; E.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(dir)}] }); return 1;`);
  const pid = await page(`const p = await K.addProject(); return p && p.id;`);
  await main(`E.dialog.showOpenDialog = E.dialog.__open; return 1;`);
  if (!pid) return { ok: false, error: 'could not add the project' };
  const t0 = Date.now();
  const start = await page(`return await K.repings.start({ pid: ${JSON.stringify(pid)}, task: ${JSON.stringify(task.prompts[0])}, driver: 'claude::${OPUS}', workers: [${JSON.stringify(REPINGS[arm])}], mode: 'bypassPermissions', rounds: ${REPING_ROUNDS}, check: 'node --test' });`);
  if (!start?.id) return { ok: false, ms: 0, error: 'not started: ' + (start?.error || '?') };
  const asks = [];
  let r;
  for (;;) {
    await new Promise((res) => setTimeout(res, 5000));
    r = await page(`return (await K.repings.list()).find((x) => x.id === ${JSON.stringify(start.id)}) || null;`);
    if (!r) return { ok: false, ms: Date.now() - t0, error: 'the run is gone' };
    // Full access can still ask where one of the app's own rules says so: nobody is here, so the run says no.
    const tids = [r.driver.tid, ...r.workers.map((w) => w.tid)];
    const ask = await page(`for (const t of ${JSON.stringify(tids)}) { const v = await K.loadThread(t); const a = v.items.find((i) => i.kind === 'approval' && i.status === 'pending'); if (a) return { t, id: a.id, what: a.reason || a.title || a.toolName }; } return null;`);
    if (ask) {
      if (asks.length >= 5) break;
      asks.push(ask.what);
      await page(`await K.decide(${JSON.stringify(ask.t)}, ${JSON.stringify(ask.id)}, { kind: 'approval', allow: false }); return 1;`);
      continue;
    }
    if (['done', 'paused', 'asked'].includes(r.status)) break;
    if (Date.now() - t0 > LIMIT_MS) {
      await page(`await K.repings.pause(${JSON.stringify(start.id)}); return 1;`);
      r = { ...r, status: 'paused', note: 'time limit' };
      break;
    }
  }
  const ms = Date.now() - t0;
  await new Promise((res) => setTimeout(res, 5000));
  const file = path.join(await main(`return E.app.getPath('userData');`), 'data', 'usage.jsonl');
  const tids = new Set([r.driver.tid, ...r.workers.map((w) => w.tid)]);
  const rows = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => tids.has(x.tid)) : [];
  const byModel = merge([rows.map((x) => ({ model: x.tid === r.driver.tid ? `driver:${x.model}` : x.model, input: x.input, output: x.output, cacheRead: x.cacheRead, cacheWrite: x.cacheWrite, cost: x.cost || 0 }))]);
  return { ms, ok: r.status === 'done', error: r.status === 'done' ? undefined : `${r.status}: ${String(r.note || '').slice(0, 200)}`, routed: [`${r.round} round${r.round === 1 ? '' : 's'}`], asks: asks.length ? asks : undefined, ...byModel.reduce(add, ZERO), byModel };
}

fs.mkdirSync(OUT, { recursive: true });
const results = path.join(OUT, 'results.jsonl');
const done = new Set(fs.existsSync(results) ? fs.readFileSync(results, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => `${r.arm}|${r.task}|${r.rep}`) : []);
async function one(arm, task, rep) {
  if (done.has(`${arm}|${task.id}|${rep}`)) return; // a stopped run picks up where it left off
  if (REPINGS[arm] && task.prompts.length > 1) return; // a reping run takes one task
  const tag = `${arm}-${task.id}-${rep}-${Date.now().toString(36)}`;
  const dir = copyTask(task, tag);
  let r;
  try {
    r = PLAIN[arm] ? await runPlain(dir, task, PLAIN[arm]) : isCodexArm(arm) ? await runCodex(dir, task, arm) : REPINGS[arm] ? await runRepings(dir, task, arm) : await runKrypt(dir, task, arm);
  } catch (e) {
    r = { ok: false, error: String(e.message).slice(0, 400) };
  }
  const c = check(task, dir);
  fs.appendFileSync(results, JSON.stringify({ at: new Date().toISOString(), arm, task: task.id, level: task.level, kind: task.kind, rep, dir: tag, pass: c.pass, why: c.why, ...r }) + '\n');
  console.log(`${new Date().toLocaleTimeString()} ${arm.padEnd(12)} ${task.id.padEnd(26)} rep ${rep} ${c.pass ? 'PASS' : 'FAIL'} ${String(Math.round((r.ms || 0) / 1000)).padStart(4)}s $${(r.cost ?? 0).toFixed(3)}${r.routed ? ' ' + r.routed.join(',') : ''}${r.error ? ' ERR ' + r.error : ''}${c.pass ? '' : ' | ' + (c.why || []).join('; ').slice(0, 160)}`);
}
// Lanes side by side: plain Claude Code processes, and the Krypt window (one arm at a time: its settings are global).
async function lane(arms) {
  for (let rep = 1; rep <= REPS; rep++) for (const task of tasks) for (const arm of arms.map((_, i) => arms[(i + rep - 1) % arms.length])) await one(arm, task, rep);
}
for (const a of ARMS) if (!PLAIN[a] && !KRYPT[a] && !KRYPT_CODEX[a] && !REPINGS[a] && !isCodexArm(a)) throw new Error('unknown arm ' + a);
console.log(`${tasks.length} tasks x ${ARMS.length} arms x ${REPS} reps -> ${results}`);
// BENCH_LANES=1 runs everything one after another, for a computer short on memory; 3 gives each plain arm its own lane.
const LANES = Number(process.env.BENCH_LANES || 2);
const plain = ARMS.filter((a) => PLAIN[a] || isCodexArm(a));
const krypt = ARMS.filter((a) => KRYPT[a] || KRYPT_CODEX[a] || REPINGS[a]);
if (LANES <= 1) {
  await lane(plain);
  await lane(krypt);
} else await Promise.all([...(LANES >= 3 ? plain.map((a) => lane([a])) : [lane(plain)]), lane(krypt)]);
