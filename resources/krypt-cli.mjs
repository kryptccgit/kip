// krypt: start, follow and read Kip Agent threads from a terminal or a script.
// Kip Agent copies this file into its data folder (bin/) and talks to it over
// 127.0.0.1 with a token it writes beside that folder (cli.json) on each start.
//
// Exit codes: 0 done, 1 failed or error, 2 waiting on you (an approval, a
// question), 3 timed out, 4 bad usage, 5 Kip Agent not running.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `krypt: drive Kip Agent threads from scripts.

  krypt projects                          The projects in Kip Agent
  krypt threads [--project P] [--active]  Threads, newest first
  krypt new <project> <prompt> [--agent A] [--model M] [--mode plan|default|acceptEdits|auto] [--worktree] [--wait]
  krypt send <thread> <message> [--wait]  Message a thread (waits for its turn if it is working)
  krypt status <thread>                   What it is doing; the exit code says it too
  krypt wait <thread> [--timeout S]       Wait until it finishes or needs you
  krypt read <thread> [--last N]          Its messages, replies and tools
  krypt stop <thread>                     Stop its turn
  krypt automations                       The automations
  krypt run <automation>                  Run an automation now

  --json prints JSON. A thread is its id (the first 8 characters are enough).
  Exit codes: 0 done, 1 failed, 2 waiting on you, 3 timed out, 4 bad usage, 5 not running.
  Approvals are answered in Kip Agent, the island or your phone, never here.`;

const EXIT = { done: 0, failed: 1, needs: 2, timeout: 3, usage: 4, down: 5 };

function parse(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2);
      if (v !== undefined) opt[k] = v;
      else if (['project', 'agent', 'model', 'mode', 'timeout', 'last'].includes(k)) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const here = path.dirname(fileURLToPath(import.meta.url));
function conn() {
  try {
    return JSON.parse(fs.readFileSync(path.join(here, '..', 'cli.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function call(cmd, body = {}) {
  const c = conn();
  if (!c) throw Object.assign(new Error("Kip Agent isn't running, or its command line is off (Settings, General)."), { code: EXIT.down });
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${c.port}/v1/${cmd}`, { method: 'POST', headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Kip Agent isn't running."), { code: EXIT.down });
  }
  const out = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  // 400 and 404 are bad usage (wrong arguments, no such thread); anything else failed in Kip Agent.
  if (!res.ok || out.error) throw Object.assign(new Error(out.error || `HTTP ${res.status}`), { code: res.status === 400 || res.status === 404 ? EXIT.usage : EXIT.failed });
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const codeOf = (st) => (st.status === 'needs' ? EXIT.needs : st.status === 'failed' ? EXIT.failed : EXIT.done);

/** Until the thread is no longer working (and nothing is queued for it). */
async function waitFor(thread, timeoutS) {
  const until = timeoutS ? Date.now() + Number(timeoutS) * 1000 : Infinity;
  for (;;) {
    const st = await call('status', { thread });
    if (st.status !== 'working' && !(st.queued > 0 && !st.queuePaused)) return st;
    if (Date.now() > until) return { ...st, timedOut: true };
    await sleep(1500);
  }
}

function showStatus(st, json) {
  if (json) return console.log(JSON.stringify(st, null, 2));
  console.log(`${st.id.slice(0, 8)} "${st.title}" · ${st.agent} · ${st.status}${st.line ? `: ${st.line}` : ''}`);
  for (const p of st.pending ?? []) console.log(`  waiting on you: ${p}`);
  if (st.timedOut) console.log('  (timed out waiting)');
  else if (st.status !== 'working' && st.reply) console.log(`\n${st.reply}`);
}

async function main() {
  const { pos, opt } = parse(process.argv.slice(2));
  const [cmd, ...rest] = pos;
  const json = !!opt.json;
  const need = (n, what) => {
    // A blank name (krypt run " ") is no name: it must not match the first thread or automation.
    if (rest.length < n || !rest[0].trim()) throw Object.assign(new Error(`Usage: krypt ${cmd} ${what}`), { code: EXIT.usage });
  };
  switch (cmd) {
    case 'projects': {
      const r = await call('projects');
      if (json) console.log(JSON.stringify(r.projects, null, 2));
      else for (const p of r.projects) console.log(`${p.name}\t${p.path}`);
      return EXIT.done;
    }
    case 'threads': {
      const r = await call('threads', { project: opt.project, active: !!opt.active });
      if (json) console.log(JSON.stringify(r.threads, null, 2));
      else for (const t of r.threads) console.log(`${t.id.slice(0, 8)}  ${t.status.padEnd(7)} ${t.title}  (${t.project} · ${t.agent})`);
      return EXIT.done;
    }
    case 'new': {
      need(2, '<project> <prompt>');
      const r = await call('new', { project: rest[0], prompt: rest.slice(1).join(' '), agent: opt.agent, model: opt.model, mode: opt.mode, worktree: !!opt.worktree });
      if (!opt.wait) {
        if (json) console.log(JSON.stringify(r, null, 2));
        else console.log(r.id);
        return EXIT.done;
      }
      const st = await waitFor(r.id, opt.timeout);
      showStatus(st, json);
      return st.timedOut ? EXIT.timeout : codeOf(st);
    }
    case 'send': {
      need(2, '<thread> <message>');
      const r = await call('send', { thread: rest[0], message: rest.slice(1).join(' ') });
      if (!opt.wait) {
        if (!json) console.log(r.queued ? 'Queued: it goes in when the current turn ends.' : 'Sent.');
        else console.log(JSON.stringify(r));
        return EXIT.done;
      }
      const st = await waitFor(r.id, opt.timeout);
      showStatus(st, json);
      return st.timedOut ? EXIT.timeout : codeOf(st);
    }
    case 'status': {
      need(1, '<thread>');
      const st = await call('status', { thread: rest[0] });
      showStatus(st, json);
      return st.status === 'working' ? EXIT.done : codeOf(st);
    }
    case 'wait': {
      need(1, '<thread>');
      const st = await waitFor(rest[0], opt.timeout);
      showStatus(st, json);
      return st.timedOut ? EXIT.timeout : codeOf(st);
    }
    case 'read': {
      need(1, '<thread>');
      const r = await call('read', { thread: rest[0], last: opt.last ? Number(opt.last) : undefined });
      console.log(json ? JSON.stringify(r, null, 2) : r.text);
      return EXIT.done;
    }
    case 'stop': {
      need(1, '<thread>');
      const r = await call('stop', { thread: rest[0] });
      if (!json) console.log(r.stopped ? 'Stopped.' : 'It was not working.');
      else console.log(JSON.stringify(r));
      return EXIT.done;
    }
    case 'automations': {
      const r = await call('automations');
      if (json) console.log(JSON.stringify(r.automations, null, 2));
      else for (const a of r.automations) console.log(`${a.id.slice(0, 8)}  ${a.enabled ? 'on ' : 'off'}  ${a.name}  (${a.project})`);
      return EXIT.done;
    }
    case 'run': {
      need(1, '<automation>');
      await call('run', { automation: rest.join(' ') });
      if (!json) console.log('Started.');
      return EXIT.done;
    }
    case undefined:
    case 'help':
    case '--help':
      console.log(HELP);
      return cmd ? EXIT.done : EXIT.usage;
    default:
      throw Object.assign(new Error(`Unknown command: ${cmd}. Try krypt help.`), { code: EXIT.usage });
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(`krypt: ${e.message}`);
    process.exit(e.code ?? EXIT.failed);
  },
);
