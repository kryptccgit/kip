// kip: talk to any AI in Kip Agent from a terminal, and start, follow and read threads from scripts.
// Kip Agent copies this file into its data folder (bin/) and talks to it over
// 127.0.0.1 with a token it writes beside that folder (cli.json) on each start.
//
// Exit codes: 0 done, 1 failed, an error, or out of quota (it carries on by itself later), 2 waiting on you (an approval, a
// question), 3 timed out, 4 bad usage, 5 Kip Agent not running.
//
// It starts for every line of a script and every Tab, so it loads little: node:http and not fetch, and the
// chat (kip-tui.mjs) only when somebody chats.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import tty from 'node:tty';
import { fileURLToPath } from 'node:url';

const HELP = `kip: any AI in Kip Agent, from your terminal.

  kip                          Chat in this folder, any folder
  kip "fix the failing test"   The same, with your first message
  kip -c                       Carry on this folder's last thread
  kip -r [thread]              Pick a thread to carry on
  kip -p "what does this do"   Print the answer and end
  git diff | kip "review it"   What is piped in goes along with it

Threads      threads, new, send, watch, status, wait, read, stop, open
Kip          kip, remember, memory, usage
Set up       projects, add, agents, automations, run
The app      up, down, status, logs, doctor, completion

  kip help <command>           One of them, with its options
  kip help options             Every option
  kip help scripts             Output for programs, and the exit codes`;

const SCRIPTS = `kip -p in a script prints the reply on stdout and nothing else there. Progress goes to stderr.

  --output text          The reply (this is what you get without it)
  --output json          One object at the end: id, status, reply, pending, costUsd, folder. --json is the same
  --output stream-json   One object per line, as it happens:
    {"type":"start","thread":"...","project":"...","agent":"...","mode":"...","folder":"..."}
    {"type":"text","text":"..."}      part of a reply; with "more":true it goes on from the part before
    {"type":"tool","text":"..."}      what it does
    {"type":"user"}, {"type":"note"}, {"type":"error"}, each with "text"
    {"type":"waiting","pending":["..."]}
    {"type":"end","thread":"...","status":"done","reply":"...","seconds":12,"exit":0}

Exit codes: 0 done, 1 failed, 2 waiting on you, 3 timed out, 4 wrong command, 5 Kip Agent is not running.
A thread that hits a limit ends the command with 1 too, since the reset can be days off. It carries on by itself then, and
"wait" says when: {"until":<milliseconds>,"why":"usage limit"}.
A script can't answer approvals: they wait in Kip Agent, the island and on your phone. A thread it starts gets no more
freedom than your default mode.`;

const LIMIT = 'A thread that hits a limit ends the wait at once, with exit code 1 and the time it carries on by itself.';
/** Every command: how to write it, what it does, more about it, its options, and what Tab offers after it. */
const COMMANDS = {
  threads: ['threads [--project P] [--active]', 'Threads, newest first', '--active: only the ones that work or wait on you.', ['project', 'active', 'json']],
  new: ['new <project> <prompt> [--wait]', 'Start a thread and print its id', `With --wait it prints the reply once it is done. ${LIMIT}`, ['wait', 'timeout', 'agent', 'model', 'mode', 'worktree', 'prompt-file', 'file', 'append', 'max-cost', 'json'], ['project']],
  send: ['send <thread> <message> [--wait]', 'Message a thread', `If it is working, the message waits for its turn. With --wait: ${LIMIT.replace(/^A/, 'a')}`, ['wait', 'timeout', 'prompt-file', 'file', 'json'], ['thread']],
  watch: ['watch [thread]', 'Follow it as it works', 'Without a thread: the one that is working. For what it did before: kip read.', ['output'], ['thread']],
  status: ['status [thread]', 'What a thread, or all of Kip Agent, is doing', 'For a thread the exit code says it too: 0 fine, 1 failed, 2 waiting on you.', ['json'], ['thread']],
  wait: ['wait <thread> [--timeout S]', 'Wait until it finishes or needs you', LIMIT, ['timeout', 'json'], ['thread']],
  read: ['read <thread> [--last N]', 'Its messages, replies and tools', '', ['last', 'json'], ['thread']],
  stop: ['stop <thread>', 'Stop its turn', '', ['json'], ['thread']],
  open: ['open [thread]', 'Show Kip Agent, on a thread', '', [], ['thread']],
  kip: ['kip "message"', 'Ask Kip himself and print the answer', 'It goes into your conversation with him. Not from a terminal an agent opened.', ['file', 'prompt-file', 'timeout', 'output']],
  remember: ['remember "fact"', 'Save something for every thread to know', 'From an agent it waits until you say yes in Kip Agent.', ['json']],
  memory: ['memory [words]', 'What is remembered, or what matches the words', '', ['json']],
  usage: ['usage [--days N]', 'Tokens and cost, by AI', 'What went through Kip Agent, at API prices. 30 days unless you say.', ['days', 'json']],
  projects: ['projects', 'The projects in Kip Agent', '', ['json']],
  add: ['add [folder]', 'Make a folder a project', '', ['json'], ['folder']],
  agents: ['agents', 'The AIs that are on, and their models', '', ['json']],
  automations: ['automations', 'The automations', '', ['json']],
  run: ['run <automation>', 'Run an automation now', '', ['json'], ['automation']],
  up: ['up', 'Start Kip Agent in the background', 'No window opens.', ['json']],
  down: ['down [--yes]', 'Quit Kip Agent', 'Says what still works, and asks first. In a script it needs --yes.', ['yes']],
  logs: ['logs [--last N] [--problems]', "The app's own log", 'The last 40 lines. --problems: only warnings and errors. Kip Agent takes keys out before it writes a line.', ['last', 'problems', 'json']],
  doctor: ['doctor', 'Check the command, the app and your AIs', 'Exit code 0 when all is well, 1 when something needs you, 5 when Kip Agent is not running.', ['json']],
  completion: ['completion <bash|zsh|fish|powershell>', 'Tab completion for your shell', `bash:        echo 'eval "$(kip completion bash)"' >> ~/.bashrc
  zsh:         echo 'eval "$(kip completion zsh)"' >> ~/.zshrc
  fish:        kip completion fish > ~/.config/fish/completions/kip.fish
  PowerShell:  add this line to the file $PROFILE names:  kip completion powershell | Out-String | Invoke-Expression`, [], ['shell']],
  version: ['version', 'The version', '', []],
  help: ['help [command]', 'This help', '', [], ['command']],
};
/** The ones that take no words: a sentence that starts with one was meant for an AI. */
const BARE = ['up', 'down', 'logs', 'doctor', 'usage'];

/** Every option: what its value is (none for a switch), and what it does. */
const OPTIONS = {
  print: ['', '-p: print the answer and end'],
  continue: ['', "-c: carry on this folder's last thread"],
  resume: ['', '-r [thread]: carry on that one'],
  agent: ['agent', '-a: which AI, for a new thread'],
  model: ['model', '-m: which model'],
  mode: ['mode', 'ask, edit, auto, plan or full. A script gets no more than your default'],
  worktree: ['', 'Work in its own copy of the repository'],
  'prompt-file': ['file', '-f: read the message from a file'],
  file: ['file', 'Send a file or picture along. As often as you like'],
  append: ['text', 'Standing instructions for a new thread, for any AI'],
  'max-cost': ['number', 'Stop the run at this many dollars. Claude only: no other AI can be stopped at an amount'],
  output: ['output', '-o: text, json or stream-json. kip help scripts'],
  json: ['', 'The same as --output json'],
  timeout: ['number', 'Give up waiting after this many seconds. The thread carries on'],
  'no-stdin': ['', "Don't look for piped text (saves up to 3 seconds where a pipe is left open)"],
  wait: ['', 'new and send: wait for the reply'],
  project: ['project', 'Which project'],
  active: ['', 'threads: only what works or waits on you'],
  last: ['number', 'read, logs: how many'],
  days: ['number', 'usage: how many days'],
  problems: ['', 'logs: only warnings and errors'],
  plain: ['', 'The chat line by line, for a screen reader. KIP_PLAIN=1 does it always'],
  yes: ['', "-y: don't ask (down)"],
  help: ['', '-h'],
  version: ['', '-v'],
};

const CHAT_HELP = `  /ai [name] [model]   The AIs, or a new thread on one
  /new                 A new thread
  /threads             This folder's threads
  /resume <id>         Carry one on
  /open                Show this thread in Kip Agent
  /stop                Stop it (Ctrl+C does too)
  /exit                Leave. The thread stays in Kip Agent.`;

const EXIT = { done: 0, failed: 1, needs: 2, timeout: 3, usage: 4, down: 5 };

const OUTPUTS = ['text', 'json', 'stream-json'];
const MODE_WORDS = { ask: 'default', edit: 'acceptEdits', full: 'bypassPermissions' };
const SHORT = { '-c': 'continue', '-p': 'print', '-r': 'resume', '-h': 'help', '-v': 'version', '-m': 'model', '-a': 'agent', '-f': 'prompt-file', '-o': 'output', '-y': 'yes' };
const IS_ID = /^[\da-f][\w-]{5,}$/i;
const wrong = (m) => Object.assign(new Error(m), { code: EXIT.usage });

/** The word meant by a mistyped one, or nothing when none is close. */
function near(word, list) {
  const w = word.toLowerCase();
  if (w.length < 2) return undefined;
  const far = (a, b) => {
    // Letters swapped, left out, added or wrong: how many.
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    return d[a.length][b.length];
  };
  const best = list.map((x) => [far(w, x), x]).sort((a, b) => a[0] - b[0])[0];
  if (best && best[0] <= (w.length < 5 ? 1 : 2)) return best[1];
  const starts = list.filter((x) => w.length > 2 && x.startsWith(w));
  return starts.length === 1 ? starts[0] : undefined;
}
const meant = (word, list, dash = '') => {
  const n = near(word, list);
  return n ? ` Did you mean ${dash}${n}?` : '';
};

function parse(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    const short = SHORT[a];
    if (short || a.startsWith('--')) {
      const eq = short ? -1 : a.indexOf('=');
      const k = short ?? a.slice(2, eq < 0 ? undefined : eq);
      if (!Object.hasOwn(OPTIONS, k)) throw wrong(`Unknown option: ${a}.${meant(k, Object.keys(OPTIONS), '--') || ' Try kip help options.'}`);
      let v = true;
      if (eq >= 0) v = a.slice(eq + 1);
      else if (OPTIONS[k][0]) {
        if (argv[i + 1] === undefined) throw wrong(`${a} needs a value.`);
        v = argv[++i];
      }
      if (OPTIONS[k][0] === 'number' && !(Number(v) > 0)) throw wrong(`${a} needs a number above 0.`);
      if (k === 'file') (opt.file ??= []).push(v);
      else opt[k] = v;
      // -r with a thread's id carries that one on.
      if (k === 'resume' && IS_ID.test(argv[i + 1] ?? '')) opt.resume = argv[++i];
    } else pos.push(a);
  }
  if (opt.mode) opt.mode = MODE_WORDS[opt.mode] ?? opt.mode;
  opt.output ??= opt.json ? 'json' : 'text';
  if (!OUTPUTS.includes(opt.output)) throw wrong(`--output is ${OUTPUTS.join(', ')}.`);
  if (opt.output === 'json') opt.json = true;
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

const down = (m) => Object.assign(new Error(m), { code: EXIT.down });

const GONE = "Kip Agent isn't running. kip up starts it.";
let mayStart = false;
/** Ask the app. What only looks finds it closed; what begins work (`ready`) starts it first. */
async function call(cmd, body = {}, seat = '') {
  let r;
  for (;;) {
    const c = conn();
    r = c ? await post(c, cmd, body, seat) : null;
    // Refused means nothing was sent, so asking again can't do a thing twice.
    if (r && !r.refused) break;
    if (!mayStart || app()?.off) throw Object.assign(down(app()?.off ? 'The kip command is switched off. Turn it on in Kip Agent: Settings, General.' : GONE), { unsent: true });
    await (starting ??= launch().finally(() => (starting = undefined)));
  }
  mayStart = false;
  // 400 and 404 are bad usage (wrong arguments, no such thread); anything else failed in Kip Agent.
  if (r.status !== 200 || r.out.error) throw Object.assign(new Error(r.out.error || `HTTP ${r.status}`), { code: r.status === 400 || r.status === 404 ? EXIT.usage : EXIT.failed, status: r.status });
  return r.out;
}

const post = (c, cmd, body, seat, timeout = 0) =>
  new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port: c.port, path: `/v1/${cmd}`, method: 'POST', agent: false, timeout, headers: { authorization: `Bearer ${c.token}`, ...(seat ? { 'x-kip-seat': seat } : {}), 'content-type': 'application/json', 'content-length': data.length } }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (raw += d));
      res.on('error', () => reject(down('Kip Agent quit.')));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, out: JSON.parse(raw) });
        } catch {
          resolve({ status: res.statusCode === 200 ? 500 : res.statusCode, out: {} });
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', (e) => (e.code === 'ECONNREFUSED' ? resolve({ refused: true }) : reject(down('Kip Agent quit.'))));
    req.end(data);
  });

const app = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(here, 'app.json'), 'utf8'));
  } catch {
    return null;
  }
};

/** For the commands that begin work, never for ones that only look: the next call starts Kip Agent when it is closed. */
const later = () => void (mayStart = true);
/** The same, now. */
async function ready(say = note) {
  telling = say;
  later();
  await call('projects');
}
let telling;
let starting;
async function launch() {
  const a = app();
  if (!a || !fs.existsSync(a.exe)) throw down(GONE);
  (telling ?? note)('Starting Kip Agent…');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(a.exe, [...a.args, '--hidden'], { detached: true, stdio: 'ignore', env, cwd: path.dirname(a.exe) });
  child.on('error', () => {});
  child.unref();
  for (const until = Date.now() + 60_000; Date.now() < until; ) {
    await sleep(200);
    const c = conn();
    const r = c && (await post(c, 'projects', {}, '').catch(() => null));
    if (r?.status === 200) return;
  }
  throw down('Kip Agent did not start within a minute. Open it by hand, then try again.');
}

/** What only the person may do: Kip Agent looks up who is asking (a second on Windows). An agent's terminal gets null. */
async function seatOf() {
  const r = await call('at/attach');
  return r.seat ?? null;
}
const NOT_YOU = 'Only you can do this, and Kip Agent could not tell that it is you: an agent started this terminal, or the program asking could not be found.';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const codeOf = (st) => (st.status === 'needs' ? EXIT.needs : st.wait || st.status === 'failed' ? EXIT.failed : EXIT.done);

// What an agent wrote may hold terminal codes (from a file it read, say): they would move the cursor or change the title.
const clean = (s) => String(s).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
const color = (stream) => stream.isTTY && !process.env.NO_COLOR;
const dim = (s) => (color(process.stderr) ? `\x1b[2m${s}\x1b[22m` : s);
/** Progress, for a person: on stderr, so what kip prints on stdout is the answer alone. */
const note = (s) => console.error(dim(s));
/** Not one that waits for a limit to reset (`wait`): it is at work again by itself then, which can be days off. */
const working = (st) => !st.wait && (st.status === 'working' || (st.queued > 0 && !st.queuePaused));

const line = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
/** The longest one question is held open, within the time left. */
const holdFor = (until) => Math.max(1, Math.min(15_000, until - Date.now()));

/**
 * Shows a thread as it works, from place `at`. With `person`, an approval is said once and waited for; without, it ends
 * there. `stream`: a JSON object per line instead. `ask`: where it is asked (Kip's own thread is the seat's).
 */
async function follow(thread, at, { person = false, mine = true, live = person, stream = false, until = Infinity, quiet = () => false, ask = (b) => call('follow', b) } = {}) {
  let have = 0;
  let sig;
  let open = false; // a line of the reply without its newline yet
  let was = ''; // the kind of thing shown last: a reply and what was done are set apart
  let asked = '';
  let began = !mine;
  const start = Date.now();
  const end = () => {
    if (open) process.stdout.write('\n');
    open = false;
  };
  for (;;) {
    const st = await ask({ thread, at, have, sig, wait: holdFor(until) });
    for (const it of st.items) {
      const text = clean(it.text);
      if (it.kind === 'user') began = true;
      if (stream) {
        line({ type: it.kind, text, ...(it.more ? { more: true } : {}) });
        continue;
      }
      if (it.kind === 'text') {
        // Stopped by the person: what was still on its way is in the thread, not here.
        if (!live || quiet()) continue;
        if (!it.more) {
          end();
          process.stdout.write('\n');
        }
        process.stdout.write(text);
        open = !text.endsWith('\n');
        was = 'text';
        continue;
      }
      end();
      if (it.kind === 'user') {
        // The message just sent is not said back.
        if (was || !mine) note(`\n> ${text}`);
      } else if (it.kind === 'error') console.error(text);
      else note(`${live && was === 'text' ? '\n' : ''}${it.kind === 'tool' ? `  · ${text}` : `  (${text})`}`);
      was = it.kind;
    }
    at = st.at;
    have = st.have;
    sig = st.sig;
    const pending = (st.pending ?? []).map(clean);
    const asks = pending.join('\n');
    if (asks && asks !== asked) {
      end();
      if (stream) line({ type: 'waiting', pending });
      else for (const p of pending) console.error(`Waiting on you: ${p}`);
      if (person) note('Answer it in Kip Agent, the island or your phone.');
    }
    asked = asks;
    // A message just sent may not be in the thread yet: its old "done" is not this turn's.
    const settled = began || Date.now() - start > 5000;
    if (settled && !working(st) && !(person && st.status === 'needs')) {
      end();
      if (st.wait && !stream) note(clean(st.line));
      return st;
    }
    if (Date.now() > until) {
      end();
      return { ...st, timedOut: true };
    }
    // The app holds its answer until there is something new. Until the turn is there it can't.
    if (sig === undefined || !settled) await sleep(sig === undefined ? (live ? 250 : 1000) : 80);
  }
}

/**
 * The person's keyboard, or null when a script runs this. On Windows without node, kip runs on Kip Agent's own program,
 * which is no console program: its stdin is the empty device even in a terminal, so the console is opened by name.
 */
let keys;
function keyboard() {
  if (keys !== undefined) return keys;
  keys = null;
  try {
    if (process.stdin.isTTY) keys = process.stdin;
    else if (process.platform === 'win32' && process.versions.electron && process.stdout.isTTY && fs.fstatSync(0).isCharacterDevice()) {
      const fd = fs.openSync('\\\\.\\CONIN$', 'r+');
      if (tty.isatty(fd)) keys = new tty.ReadStream(fd);
    }
  } catch {
    /* no console */
  }
  return keys;
}

/** What was piped in. A pipe nobody writes to (many tools leave one open) is given three seconds; "-" waits for it. */
async function piped(wait) {
  if (keyboard()) return '';
  return new Promise((resolve) => {
    let out = '';
    const done = () => {
      clearTimeout(t);
      process.stdin.destroy();
      resolve(out.trim());
    };
    const t = wait ? undefined : setTimeout(done, 3000);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => {
      clearTimeout(t);
      out += d;
    });
    process.stdin.on('end', done);
    process.stdin.on('error', done);
  });
}

/** Any folder will do: one that is no project gets a scratch place in Kip Agent with its first thread. */
const folderOf = (opt) => call('where', { cwd: process.cwd(), agent: opt.agent, model: opt.model });

/** The chat a person types in (kip-tui.mjs). False: this terminal belongs to an agent, which gets the plain one. */
async function person(opt, prompt) {
  const { chat: tui } = await import('./kip-tui.mjs');
  // Who is asking is looked up while the first screen is there already.
  let seat = call('at/attach');
  seat.catch(() => {});
  const now = new Set(['sit', 'menu', 'skills', 'list']);
  const who = await Promise.race([seat, sleep(250)]);
  if (who?.refused) return note(who.refused) ?? null;
  const verb = async (v, body) => {
    if (v[0] === '/') return call(v.slice(1), body);
    if (now.has(v)) return call(`at/${v}`, body);
    const mine = seat;
    const s = await mine.catch(() => ({}));
    if (s.refused) throw Object.assign(new Error(s.refused), { code: EXIT.down, refused: true });
    try {
      if (!s.seat) throw Object.assign(new Error('No seat yet.'), { status: 403 });
      return await call(`at/${v}`, body, s.seat);
    } catch (e) {
      if (e.status !== 403) throw e;
      // Kip Agent started again since: it looks who is asking anew.
      if (seat === mine) (seat = call('at/attach')).catch(() => {});
      const n = await seat;
      if (n.refused) throw Object.assign(new Error(n.refused), { code: EXIT.down, refused: true });
      return call(`at/${v}`, body, n.seat);
    }
  };
  return tui(verb, keyboard(), { cwd: process.cwd(), dataDir: path.join(here, '..'), prompt, last: !!opt.continue, resume: opt.resume, agent: opt.agent, model: opt.model, mode: opt.mode, worktree: !!opt.worktree, start: () => ready(() => {}) });
}

const start = (opt, prompt, project = opt.project) => call('new', { project, cwd: process.cwd(), prompt, agent: opt.agent, model: opt.model, mode: opt.mode, worktree: !!opt.worktree, ...(opt.file ? { files: opt.file } : {}), ...(opt.append ? { append: opt.append } : {}), ...(opt['max-cost'] ? { maxCost: Number(opt['max-cost']) } : {}) });
const send = (opt, thread, message) => call('send', { thread, message, ...(opt.file ? { files: opt.file } : {}) });

const MODE_NAMES = { plan: 'Plan', default: 'Ask first', acceptEdits: 'Edit freely', auto: 'Auto', bypassPermissions: 'Full access' };
/** A script gets no more than the person's default mode: said, so nobody wonders why it asks. */
const capped = (opt, t) => {
  if (opt.mode && t.mode && t.mode !== opt.mode) note(`It runs in "${MODE_NAMES[t.mode] ?? t.mode}": a script gets no more freedom than your default mode.`);
};

const files = (opt) => {
  opt.file = opt.file?.map((f) => {
    const full = path.resolve(f);
    try {
      if (!fs.statSync(full).isFile()) throw 0;
      fs.accessSync(full, fs.constants.R_OK);
    } catch {
      throw wrong(`Can't read the file ${f}.`);
    }
    return full;
  });
};

/** The message: the words given, then --prompt-file, then what is piped in. */
async function promptOf(words, opt, pipe = true) {
  files(opt);
  const parts = [words.filter((x) => x !== '-').join(' ').trim()];
  if (opt['prompt-file'] && opt['prompt-file'] !== '-') {
    try {
      parts.push(fs.readFileSync(opt['prompt-file'], 'utf8').replace(/^\uFEFF/, '').trim());
    } catch {
      throw wrong(`Can't read the file ${opt['prompt-file']}.`);
    }
  }
  const dash = words.includes('-') || opt['prompt-file'] === '-';
  if (dash || (pipe && !opt['no-stdin'])) parts.push(await piped(dash));
  const prompt = parts.filter(Boolean).join('\n\n');
  if (Buffer.byteLength(prompt) > 200_000) throw wrong('That is too much text for one message. Send it as a file: --file.');
  return prompt;
}

/** One job in this folder: the reply on stdout, what it does on stderr. */
async function once(opt, prompt) {
  const old = opt.resume || opt.continue;
  if (opt.resume === true) throw wrong('Say which thread: kip -p -r <thread> "message". kip threads lists them.');
  if (old && (opt.append || opt['max-cost'])) throw wrong('--append and --max-cost are for a new thread.');
  let t;
  let at = 0;
  if (old) {
    if (opt.resume) t = await call('status', { thread: opt.resume });
    else {
      t = (await folderOf(opt)).last;
      if (!t) throw wrong('There is no thread in this folder to carry on.');
    }
    if (opt.agent || opt.model || opt.mode || opt.worktree) note('It keeps the AI, model, mode and folder it has.');
    ({ at } = await send(opt, t.id, prompt));
    note(`${t.id.slice(0, 8)} "${clean(t.title)}" · ${clean(t.agent)}`);
  } else {
    t = await start(opt, prompt);
    note(`${t.id.slice(0, 8)} · ${clean(t.project)} · ${clean(t.agent)}${t.branch ? ` · on ${clean(t.branch)}` : ''}`);
    capped(opt, t);
  }
  return see(opt, t, at, { stop: () => call('stop', { thread: t.id }) });
}

/** Follows a turn just sent and prints it the way --output says. */
async function see(opt, t, at, { stop, ask } = {}) {
  const began = Date.now();
  const stream = opt.output === 'stream-json';
  if (stream) line({ type: 'start', thread: t.id, project: t.project, agent: t.agent, mode: t.mode, folder: t.folder, branch: t.branch });
  let stopping = false;
  process.on('SIGINT', () => {
    if (stopping) process.exit(EXIT.failed);
    stopping = true;
    note('\nStopping it. Ctrl+C again leaves it.');
    stop().catch(() => process.exit(EXIT.failed));
  });
  const live = !!process.stdout.isTTY && opt.output === 'text';
  const until = opt.timeout ? began + Number(opt.timeout) * 1000 : Infinity;
  const st = await follow(t.id, at, { person: !!keyboard() && live, live, stream, quiet: () => stopping, until, ...(ask ? { ask } : {}) });
  const code = stopping ? EXIT.failed : st.timedOut ? EXIT.timeout : codeOf(st);
  if (stream) line({ type: 'end', thread: st.id, status: st.status, reply: clean(st.reply ?? ''), pending: st.pending?.length ? st.pending.map(clean) : undefined, costUsd: st.costUsd, ...(st.wait ? { wait: st.wait } : {}), ...(st.timedOut ? { timedOut: true } : {}), ...(stopping ? { stopped: true } : {}), seconds: Math.round((Date.now() - began) / 1000), exit: code });
  else if (opt.json) console.log(JSON.stringify({ ...st, items: undefined, at: undefined, have: undefined, sig: undefined }, null, 2));
  else if (!live && st.reply && !st.timedOut) console.log(clean(st.reply));
  if (st.timedOut) note(`Timed out. It is still working${ask ? '' : `: kip watch ${t.id.slice(0, 8)}`}.`);
  return code;
}

async function chat(opt) {
  const w = await folderOf(opt);
  let id = '';
  let pick = { agent: opt.agent, model: opt.model };
  let busy = false;
  let leaving = false;
  let stopping = false;
  const say = (s) => console.log(s);
  say(`Kip · ${clean(w.project?.name ?? opt.project ?? path.basename(process.cwd()))}${opt.continue && w.last ? '' : w.ai ? ` · ${clean(w.ai)}` : ''}`);
  if (!w.ai) say('No AI is set up yet. Turn one on in Kip Agent: Settings, Models.');
  if (opt.continue) {
    if (!w.last) say(dim('There is no thread here to carry on, so this is a new one.'));
    else {
      id = w.last.id;
      say(`Carrying on "${clean(w.last.title)}" · ${clean(w.last.agent)}`);
      if (w.last.reply) say(`\n${clean(w.last.reply)}`);
    }
  }
  say(dim('Type what you want done. /help for the rest, /exit to leave.'));
  const rl = readline.createInterface({ input: keyboard(), output: process.stdout, prompt: '\n> ', historySize: 200 });
  const again = () => !leaving && rl.prompt();

  const talk = async (text) => {
    if (busy) {
      await call('send', { thread: id, message: text });
      return note('Sent. It goes in when this turn ends.');
    }
    busy = true;
    try {
      let at = 0;
      if (id) ({ at } = await call('send', { thread: id, message: text }));
      else {
        const t = await start({ ...opt, ...pick }, text);
        capped(opt, t);
        id = t.id;
        note(`  ${id.slice(0, 8)} · ${clean(t.agent)}`);
      }
      const st = await follow(id, at, { person: true, quiet: () => stopping });
      if (st.queuePaused && st.queued) note('What you sent after it is on hold: open the thread in Kip Agent to send it.');
    } finally {
      busy = stopping = false;
    }
  };

  const command = async (line) => {
    const [cmd, ...rest] = line.slice(1).trim().split(/\s+/);
    if (busy && ['ai', 'new', 'resume'].includes(cmd)) return say('It is still working. /stop stops it.');
    switch (cmd) {
      case 'help':
        return say(CHAT_HELP);
      case 'exit':
      case 'quit':
        leaving = true;
        return rl.close();
      case 'new':
        id = '';
        return say('New thread.');
      case 'stop':
        if (!busy) return say('It is not working.');
        stopping = true;
        return void (await call('stop', { thread: id }));
      case 'open':
        return void (await call('open', { thread: id || undefined }));
      case 'threads': {
        const r = await call('threads', { project: w.project?.id ?? opt.project, cwd: process.cwd() });
        if (!r.threads.length) say('None yet.');
        for (const t of r.threads.slice(0, 15)) say(row(t));
        return;
      }
      case 'resume': {
        if (!rest[0]) return say('Say which: /resume and the start of its id. /threads lists them.');
        const t = await call('status', { thread: rest[0] });
        id = t.id;
        say(`Carrying on "${clean(t.title)}" · ${clean(t.agent)}`);
        if (t.reply) say(`\n${clean(t.reply)}`);
        return;
      }
      case 'ai': {
        const r = await call('agents');
        if (!rest.length) return showAgents(r.agents, 8);
        // A name may hold spaces ("Gemini CLI"): the longest start of the line that is one. The rest is a model.
        const words = rest.join(' ').toLowerCase();
        const hit = r.agents.filter((a) => words === a.name.toLowerCase() || words.startsWith(`${a.name.toLowerCase()} `)).sort((a, b) => b.name.length - a.name.length)[0];
        const next = hit ? { agent: hit.name, model: rest.join(' ').slice(hit.name.length).trim() || undefined } : { agent: rest[0], model: rest.slice(1).join(' ') || undefined };
        const now = await call('where', { cwd: process.cwd(), ...next });
        pick = next;
        id = '';
        return say(`New thread on ${clean(now.ai)}.`);
      }
      default:
        return say(`There is no /${cmd}. /help lists them.`);
    }
  };

  const take = async (text) => {
    if (!text.trim()) return again();
    try {
      await (text.startsWith('/') && !text.includes('\n') ? command(text) : talk(text));
    } catch (e) {
      console.error(`kip: ${e.message}`);
      if (e.code === EXIT.down) leaving = true;
      if (leaving) rl.close();
    }
    if (!busy) again();
  };
  // Lines that arrive together were pasted: one message, not one each.
  let lines = [];
  let timer;
  rl.on('line', (l) => {
    lines.push(l);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const text = lines.join('\n');
      lines = [];
      void take(text);
    }, 40);
  });
  rl.on('SIGINT', () => {
    if (busy) {
      stopping = true;
      note('\nStopping it.');
      return void call('stop', { thread: id }).catch(() => {});
    }
    if (!rl.line) return rl.close();
    rl.write(null, { ctrl: true, name: 'u' });
  });
  const closed = new Promise((r) => rl.on('close', r));
  again();
  await closed;
  if (id) say(dim(`\nThis thread is in Kip Agent. Carry it on with: kip -c`));
  return EXIT.done;
}

const row = (t) => `${t.id.slice(0, 8)}  ${t.status.padEnd(7)} ${clean(t.title)}  (${clean(t.project)} · ${clean(t.agent)})`;
function showAgents(agents, most = Infinity) {
  if (!agents.length) console.log('None is on. Turn one on in Kip Agent: Settings, Models.');
  for (const a of agents) {
    console.log(`${clean(a.name)}${a.default ? '  (your default)' : ''}`);
    const m = a.models.slice(0, most).map(clean);
    if (m.length) console.log(dim(`  ${m.join(', ')}${a.models.length > m.length ? `, and ${a.models.length - m.length} more: kip agents` : ''}`));
  }
}

/** Until the thread is no longer working (and nothing is queued for it). */
async function waitFor(thread, timeoutS) {
  const until = timeoutS ? Date.now() + Number(timeoutS) * 1000 : Infinity;
  for (;;) {
    const asked = Date.now();
    const st = await call('status', { thread, wait: holdFor(until) });
    if (!working(st)) return st;
    if (Date.now() > until) return { ...st, timedOut: true };
    // Held by the app until it is done, so this is only for one that answers at once.
    if (Date.now() - asked < 500) await sleep(500);
  }
}

function showStatus(st, json) {
  if (json) return console.log(JSON.stringify(st, null, 2));
  console.log(clean(`${st.id.slice(0, 8)} "${st.title}" · ${st.agent} · ${st.wait ? '' : st.status}${st.line ? `${st.wait ? '' : ': '}${st.line}` : ''}`));
  for (const p of st.pending ?? []) console.log(`  waiting on you: ${clean(p)}`);
  if (st.timedOut) console.log('  (timed out waiting)');
  else if (st.status !== 'working' && st.reply) console.log(`\n${clean(st.reply)}`);
}

const pad = (n, s) => String(s).padEnd(n);
const clock = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const big = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
const usd = (n) => `$${n.toFixed(2)}`;

function help(what) {
  if (!what) return HELP;
  if (what === 'scripts') return SCRIPTS;
  const opts = (list) => list.map((k) => `  ${pad(26, `--${k}${OPTIONS[k][0] ? ` <${OPTIONS[k][0]}>` : ''}`)}${OPTIONS[k][1]}`).join('\n');
  if (what === 'options') return opts(Object.keys(OPTIONS).filter((k) => k !== 'help' && k !== 'version'));
  if (!Object.hasOwn(COMMANDS, what)) throw wrong(`There is no command ${what}.${meant(what, Object.keys(COMMANDS)) || ' kip help lists them.'}`);
  const [use, does, more, list, at] = COMMANDS[what];
  return [`kip ${use}`, '', `  ${does}.`, more && `  ${more}`, list.length && `\n${opts(list)}`, at?.includes('thread') && "\n  A thread is its id: the first 8 characters are enough. kip threads lists them."].filter((x) => x || x === '').join('\n');
}

/** All of Kip Agent: what works, what waits, what comes next. */
function showState(s) {
  console.log(`Kip Agent ${s.version}, running since ${clock(s.startedAt)}`);
  const some = (status, head) => {
    const list = s.threads.filter((t) => t.status === status);
    if (list.length) console.log(`\n${head}`);
    for (const t of list) console.log(`  ${t.id.slice(0, 8)}  ${clean(t.title)}  (${[t.project, t.agent].filter(Boolean).map(clean).join(' · ')})`);
  };
  some('working', 'Working');
  some('needs', 'Waiting on you');
  if (!s.threads.length) console.log('Nothing is working.');
  if (s.next) console.log(`\nNext automation: ${clean(s.next.name)}, ${clock(s.next.at)}`);
}

/** The app's log, read from its files: it is there when the app is not. Keys are taken out before a line is written (electron/applog.ts). */
function logLines(most, problems) {
  const dir = path.join(here, '..', 'logs');
  let days = [];
  try {
    days = fs.readdirSync(dir).filter((f) => /^krypt-agent-[\d-]+\.log$/.test(f)).sort().reverse();
  } catch {
    /* none yet */
  }
  let out = [];
  for (const f of days) {
    const day = [];
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)) {
      const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (INFO|WARN|ERROR) +\[([^\]]*)\] (.*)$/.exec(l);
      if (m) day.push({ at: m[1], level: m[2].toLowerCase(), source: m[3], text: clean(m[4]) });
      else if (l && day.length) day[day.length - 1].text += `\n${clean(l).replace(/^ {4}/, '')}`;
    }
    out = [...day.filter((l) => !problems || l.level !== 'info'), ...out];
    if (out.length >= most) break;
  }
  return out.slice(-most);
}

/** Every kip on the PATH, in the order a terminal looks. */
function onPath() {
  const names = process.platform === 'win32' ? ['kip.exe', 'kip.cmd', 'kip.bat'] : ['kip'];
  const out = [];
  for (const d of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const f = names.map((n) => path.join(d.replace(/^"|"$/g, ''), n)).find((x) => fs.existsSync(x));
    if (f) out.push(f);
  }
  return out;
}

async function doctor(json) {
  const a = app();
  const rows = []; // [state, what, words]: state is ok, bad (needs you) or off (nothing wrong)
  const real = (f) => {
    try {
      return path.dirname(fs.realpathSync(f)).toLowerCase();
    } catch {
      return '';
    }
  };
  let s = null;
  let why = '';
  try {
    s = await call('state');
  } catch (e) {
    why = e.message;
  }
  rows.push(['ok', 'Command', `${a?.version ?? 'version unknown'}, in ${here}`]);
  const found = onPath();
  const mine = found.findIndex((f) => real(f) === real(path.join(here, 'kip.mjs')));
  if (mine === 0) rows.push(['ok', 'PATH', 'your terminal finds this one']);
  else if (found.length) rows.push(['bad', 'PATH', `another kip comes first: ${found[0]}`]);
  else rows.push(['bad', 'PATH', `your terminal does not find kip. Kip Agent, Settings, General puts it there. A terminal opened before that has to be opened again`]);
  rows.push(['ok', 'Runs on', process.versions.electron ? `Kip Agent's own Node ${process.versions.node}. No node on the PATH, which is fine` : `Node ${process.versions.node}`]);
  if (!s) rows.push(['bad', 'Kip Agent', why]);
  else if (a?.version && a.version !== s.version) rows.push(['bad', 'Kip Agent', `${s.version} is running, but this command is from ${a.version}. Quit Kip Agent and start it again`]);
  else rows.push(['ok', 'Kip Agent', `${s.version}, running since ${clock(s.startedAt)}`]);
  const ais = s ? (await call('ais')).ais : [];
  const on = ais.filter((x) => !x.why);
  if (s && !on.length) rows.push(['bad', 'AIs', 'none is ready. Turn one on in Kip Agent: Settings, Models']);
  for (const x of on) rows.push(['ok', clean(x.name), `ready${x.default ? ', your default' : ''}`]);
  // One that is on and can't start is only a fault when the person counts on it.
  const no = ais.filter((x) => x.why && x.on && !(x.unset && !x.default));
  for (const x of no) rows.push([x.default ? 'bad' : 'off', clean(x.name), clean(x.why)]);
  const off = ais.filter((x) => x.why && !no.includes(x));
  if (off.length) rows.push(['off', 'Not set up', off.map((x) => clean(x.name)).join(', ')]);
  const today = new Date().toISOString().slice(0, 10);
  const errors = logLines(5000, true).filter((l) => l.level === 'error' && l.at.startsWith(today)).length;
  if (errors) rows.push(['off', 'Log', `${errors} error${errors === 1 ? '' : 's'} today: kip logs --problems`]);
  const code = !s ? EXIT.down : rows.some((r) => r[0] === 'bad') ? EXIT.failed : EXIT.done;
  const wide = Math.max(...rows.map((r) => r[1].length)) + 1;
  if (json) console.log(JSON.stringify({ ok: code === EXIT.done, checks: rows.map(([state, name, text]) => ({ state, name, text })) }, null, 2));
  else for (const [state, name, text] of rows) console.log(`${{ ok: 'ok ', bad: '!! ', off: '-  ' }[state]} ${pad(wide, name)} ${text}`);
  return code;
}

function showUsage(u) {
  const t = u.total;
  if (!t.turns) console.log(`Nothing went through Kip Agent in the last ${u.days} days.`);
  else {
    const gap = (x) => (x.noPrice ? ' (some of it has no known price)' : '');
    console.log(`The last ${u.days} days, at API prices\n`);
    console.log(`  ${usd(t.cost)}${gap(t)}, ${big(t.input + t.output + t.cacheRead + t.cacheWrite)} tokens, ${t.turns} turn${t.turns === 1 ? '' : 's'}`);
    console.log(`  Today ${usd(u.today)}, this month ${usd(u.month)}\n`);
    const w = Math.min(28, Math.max(...u.byAgent.map((a) => clean(a.name).length)));
    for (const a of u.byAgent) console.log(`  ${pad(w, clean(a.name))}  ${usd(a.cost).padStart(9)}  ${big(a.tokens).padStart(7)} tokens  ${a.turns} turn${a.turns === 1 ? '' : 's'}${gap(a)}`);
  }
}

/** Yes or no at the keyboard. */
const sure = (q) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: keyboard(), output: process.stderr });
    rl.on('close', () => resolve(false));
    rl.question(`${q} [y/N] `, (a) => {
      resolve(/^y(es)?$/i.test(a.trim()));
      rl.close();
    });
  });

async function quit(opt) {
  let s;
  try {
    s = await call('state');
  } catch (e) {
    if (e.code !== EXIT.down) throw e;
    console.log("Kip Agent isn't running.");
    return EXIT.done;
  }
  for (const t of s.threads) console.error(`${t.status === 'needs' ? 'Waits on you' : 'Still working'}: ${t.id.slice(0, 8)} ${clean(t.title)}`);
  if (!opt.yes) {
    if (!keyboard()) throw wrong('Nobody is here to ask. kip down --yes quits it.');
    if (!(await sure(s.threads.length ? 'Quitting stops that. Quit Kip Agent?' : 'Quit Kip Agent? Automations do not run while it is closed.'))) {
      console.log('Left running.');
      return EXIT.failed;
    }
  }
  const seat = await seatOf();
  if (!seat) throw Object.assign(new Error(NOT_YOU), { code: EXIT.failed });
  await call('at/quitapp', {}, seat);
  // Gone once its address file is.
  for (const until = Date.now() + 15_000; Date.now() < until; await sleep(100)) {
    const c = conn();
    if (!c || (await post(c, 'projects', {}, '').catch(() => ({ refused: true }))).refused) {
      console.log('Kip Agent quit.');
      return EXIT.done;
    }
  }
  throw new Error('Kip Agent was told to quit and is still there.');
}

const SHELLS = {
  bash: `_kip() {
  local IFS=$'\\n' line
  COMPREPLY=()
  while IFS=$'\\t' read -r line _; do
    line=\${line%$'\\r'}
    if [ "$line" = ":files" ]; then compopt -o default 2>/dev/null; return; fi
    [ -n "$line" ] && COMPREPLY+=("$(printf %q "$line")")
  done < <(kip __complete "=\${COMP_WORDS[COMP_CWORD]}" "\${COMP_WORDS[@]:1:COMP_CWORD-1}" 2>/dev/null)
}
complete -F _kip kip`,
  zsh: `_kip() {
  local line; local -a names notes
  while IFS=$'\\t' read -r line note; do
    if [[ $line == ':files' ]]; then _files; return; fi
    names+=("$line"); notes+=("\${line}  \${note}")
  done < <(kip __complete "=\${words[CURRENT]}" "\${(@)words[2,CURRENT-1]}" 2>/dev/null)
  (( \${#names} )) && compadd -l -d notes -a names
}
(( $+functions[compdef] )) || { autoload -Uz compinit && compinit; }
compdef _kip kip`,
  fish: `function __kip_complete
  set -l before (commandline -opc)
  set -l out (kip __complete "="(commandline -ct) $before[2..-1] 2>/dev/null)
  if test "$out[1]" = ":files"
    __fish_complete_path (commandline -ct)
  else
    printf '%s\\n' $out
  end
end
complete -c kip -f -a '(__kip_complete)'`,
  // Words with other characters go as "_": kip.cmd is a batch file, and cmd would read them as its own.
  powershell: `Register-ArgumentCompleter -Native -CommandName kip, kip.cmd -ScriptBlock {
  param($word, $ast, $at)
  $safe = { param($w) if ("$w" -match '^[\\w.\\-/\\\\:~]*$') { "$w" } else { '_' } }
  $now = "$word"; if ($now -notmatch '^[\\w.\\-/\\\\:~]*$') { $now = '' }
  $before = @($ast.CommandElements | Select-Object -Skip 1 | Where-Object { $_.Extent.EndOffset -lt $at } | ForEach-Object { & $safe $_.Extent.Text })
  $old = [Console]::OutputEncoding; try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
  $lines = @(kip.cmd __complete "=$now" @before 2>$null)
  try { [Console]::OutputEncoding = $old } catch {}
  foreach ($l in $lines) {
    if ($l -eq ':files' -or -not $l) { return }
    $v, $note = $l -split "\`t", 2
    $put = if ($v -match '^[\\w.\\-]+$') { $v } else { "'" + $v.Replace("'", "''") + "'" }
    [System.Management.Automation.CompletionResult]::new($put, $v, 'ParameterValue', $(if ($note) { $note } else { $v }))
  }
}`,
};

/** What Tab offers for the word `now`, after the words `before`: [word, note] each, or files. Never starts the app, never waits long for it. */
async function complete(now, before) {
  const names = async () => {
    const c = conn();
    const r = c && (await post(c, 'words', {}, '', 1500).catch(() => null));
    return r?.status === 200 ? r.out : { projects: [], automations: [], threads: [], agents: [] };
  };
  let cmd;
  let nth = 0;
  let value = '';
  let agent = '';
  for (let i = 0; i < before.length; i++) {
    const w = before[i];
    const k = SHORT[w] ?? (w.startsWith('--') ? w.slice(2) : '');
    if (k) {
      value = Object.hasOwn(OPTIONS, k) ? OPTIONS[k][0] : '';
      if (k === 'resume' && i === before.length - 1) value = 'thread';
      if (value && i < before.length - 1) {
        if (k === 'agent') agent = before[i + 1].toLowerCase();
        i++;
        value = '';
      }
    } else if (cmd === undefined) cmd = w;
    else nth++;
  }
  const known = cmd !== undefined && Object.hasOwn(COMMANDS, cmd) ? COMMANDS[cmd] : null;
  const kind = value || (now.startsWith('-') ? 'option' : cmd === undefined ? 'command' : known?.[4]?.[nth] ?? '');
  const of = {
    command: () => Object.entries(COMMANDS).map(([k, v]) => [k, v[1]]),
    // After a command, its own; before one, those for a message.
    option: () => (known ? known[3] : ['print', 'continue', 'resume', 'agent', 'model', 'mode', 'worktree', 'prompt-file', 'file', 'append', 'max-cost', 'output', 'timeout', 'help', 'version']).map((k) => [`--${k}`, OPTIONS[k][1]]),
    mode: () => [['ask', 'Ask first'], ['edit', 'Edit freely'], ['auto', 'Auto'], ['plan', 'Plan'], ['full', 'Full access']],
    output: () => OUTPUTS.map((x) => [x, '']),
    shell: () => Object.keys(SHELLS).map((x) => [x, '']),
    thread: async () => (await names()).threads.map((t) => [t.id, t.title]),
    project: async () => (await names()).projects.map((p) => [p, '']),
    automation: async () => (await names()).automations.map((p) => [p, '']),
    agent: async () => (await names()).agents.map((a) => [a.name, a.default ? 'your default' : '']),
    model: async () => (await names()).agents.filter((a) => (agent ? a.name.toLowerCase().includes(agent) : true)).flatMap((a) => a.models.map((m) => [m, a.name])),
    file: () => [[':files', '']],
    folder: () => [[':files', '']],
  };
  const list = of[kind] ? await of[kind]() : [];
  const flat = (x) => clean(x).replace(/\s+/g, ' ').trim();
  return list.filter(([w]) => w === ':files' || w.toLowerCase().startsWith(now.toLowerCase())).map(([w, d]) => (d ? `${flat(w)}\t${flat(d).slice(0, 70)}` : flat(w)));
}

async function main() {
  // Before the options are read: what is being typed may be half an option.
  if (process.argv[2] === '__complete') {
    for (const l of await complete((process.argv[3] ?? '').replace(/^=/, ''), process.argv.slice(4))) console.log(l);
    return EXIT.done;
  }
  const { pos, opt } = parse(process.argv.slice(2));
  if (opt.help) pos.splice(0, pos.length, 'help', ...(Object.hasOwn(COMMANDS, pos[0] ?? '') ? [pos[0]] : []));
  if (opt.version) pos.splice(0, pos.length, 'version');
  const [cmd, ...rest] = pos;
  const json = !!opt.json;
  const show = (v) => console.log(JSON.stringify(v, null, 2));
  const need = (n, what) => {
    // A blank name (kip run " ") is no name: it must not match the first thread or automation.
    if (rest.length < n || !rest[0].trim()) throw wrong(`Usage: kip ${cmd} ${what}`);
  };
  if (BARE.includes(cmd) && rest.length) throw wrong(`kip ${cmd} takes no words. To ask an AI, put it in quotes: kip "${pos.join(' ')}"`);
  switch (cmd) {
    case 'up': {
      later();
      const s = await call('state');
      if (json) show(s);
      else console.log(`Kip Agent ${s.version} is running.`);
      return EXIT.done;
    }
    case 'down':
      return quit(opt);
    case 'logs': {
      const list = logLines(opt.last ? Math.ceil(Number(opt.last)) : 40, !!opt.problems);
      if (json) show(list);
      else if (!list.length) console.log(opt.problems ? 'No warnings or errors in the log.' : 'There is no log yet.');
      else for (const l of list) console.log(`${clock(l.at)}  ${pad(5, l.level)}  [${l.source}] ${l.text.replace(/\n/g, '\n    ')}`);
      return EXIT.done;
    }
    case 'doctor':
      return doctor(json);
    case 'usage': {
      const u = await call('usage', { days: opt.days ? Number(opt.days) : 30 });
      if (json) show(u);
      else showUsage(u);
      return EXIT.done;
    }
    case 'memory': {
      let r = await call('memory', { query: rest.join(' ') });
      if (r.person) {
        const seat = await seatOf();
        if (!seat) throw Object.assign(new Error(NOT_YOU), { code: EXIT.failed });
        r = await call('at/known', { query: rest.join(' ') }, seat);
      }
      if (json) show(r.facts);
      else if (!r.facts.length) console.log(rest.length ? 'Nothing remembered matches that.' : 'Nothing is remembered yet. kip remember "..." saves something.');
      else for (const f of r.facts) console.log(`- ${clean(f.text)}`);
      return EXIT.done;
    }
    case 'remember': {
      need(1, '"what every thread should know"');
      later();
      const seat = await seatOf();
      const r = seat ? await call('at/keepfact', { text: rest.join(' ') }, seat) : await call('remember', { text: rest.join(' ') });
      if (json) show(r);
      else console.log(r.saved ? (r.existed ? 'It knew that already.' : `Remembered.${r.dropped ? ` The memory is full, so the oldest ${r.dropped === 1 ? 'one' : r.dropped} went.` : ''}`) : 'It waits for you to say yes in Kip Agent.');
      return EXIT.done;
    }
    case 'kip': {
      const text = await promptOf(rest, opt);
      if (!text) throw wrong('Usage: kip kip "message"');
      later();
      const seat = await seatOf();
      if (!seat) throw Object.assign(new Error(NOT_YOU), { code: EXIT.failed });
      const k = await call('at/tellkip', { text, ...(opt.file ? { files: opt.file } : {}) }, seat);
      return see(opt, { id: k.id, project: 'Kip', agent: 'Kip' }, k.at, { ask: (b) => call('at/tail', b, seat), stop: () => call('at/halt', { thread: k.id }, seat) });
    }
    case 'completion': {
      const sh = (rest[0] ?? '').toLowerCase().replace(/^pwsh$/, 'powershell');
      if (!Object.hasOwn(SHELLS, sh)) throw wrong(`Usage: kip ${COMMANDS.completion[0]}. kip help completion says where it goes.`);
      console.log(SHELLS[sh]);
      return EXIT.done;
    }
    case 'add': {
      later();
      const r = await call('add', { path: path.resolve(rest[0] ?? '.') });
      console.log(json ? JSON.stringify(r, null, 2) : `${r.name} is a project now: ${r.path}`);
      return EXIT.done;
    }
    case 'agents': {
      const r = await call('agents');
      if (json) console.log(JSON.stringify(r.agents, null, 2));
      else showAgents(r.agents);
      return EXIT.done;
    }
    case 'open': {
      later();
      await call('open', { thread: rest[0] });
      return EXIT.done;
    }
    case 'watch': {
      if (!rest.length) {
        const { threads } = await call('threads', { active: true });
        if (!threads.length) {
          console.log('Nothing is working.');
          return EXIT.done;
        }
        if (threads.length > 1) {
          for (const t of threads) console.error(row(t));
          throw wrong('More than one is working. Say which: kip watch <thread>');
        }
        rest.push(threads[0].id);
      }
      const now = await call('status', { thread: rest[0] });
      if (opt.output !== 'text') return see(opt, now, undefined, { stop: async () => process.exit(EXIT.done) });
      note(clean(`${now.id.slice(0, 8)} "${now.title}" · ${now.agent} · ${now.wait ? now.line : now.status}`));
      if (!working(now) && now.status !== 'needs') {
        if (now.reply) console.log(clean(now.reply));
        return codeOf(now);
      }
      // From here on: what it did before is in kip read.
      const since = Date.now();
      const st = await follow(now.id, undefined, { person: !!process.stdout.isTTY, live: true, mine: false });
      note(`\n${st.wait ? 'Stopped at a limit' : { done: 'Done', failed: 'Failed', needs: 'Waiting on you', idle: 'Stopped' }[st.status] ?? st.status} after ${Math.round((Date.now() - since) / 1000)} s of watching${st.costUsd ? `. The thread has cost ${usd(st.costUsd)} so far` : ''}.`);
      return codeOf(st);
    }
    case 'version':
      console.log(app()?.version ?? 'unknown');
      return EXIT.done;
    case 'projects': {
      const r = await call('projects');
      if (json) console.log(JSON.stringify(r.projects, null, 2));
      else for (const p of r.projects) console.log(`${p.name}\t${p.path}`);
      return EXIT.done;
    }
    case 'threads': {
      const r = await call('threads', { project: opt.project, active: !!opt.active });
      if (json) console.log(JSON.stringify(r.threads, null, 2));
      else for (const t of r.threads) console.log(row(t));
      return EXIT.done;
    }
    case 'new': {
      need(1, '<project> <prompt>');
      const prompt = await promptOf(rest.slice(1), opt, false);
      if (!prompt) throw wrong('Usage: kip new <project> <prompt>');
      later();
      const r = await start(opt, prompt, rest[0]);
      capped(opt, r);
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
      need(1, '<thread> <message>');
      const message = await promptOf(rest.slice(1), opt, false);
      if (!message) throw wrong('Usage: kip send <thread> <message>');
      later();
      const r = await send(opt, rest[0], message);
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
      if (!rest.length) {
        const s = await call('state');
        if (json) show(s);
        else showState(s);
        return EXIT.done;
      }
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
      console.log(json ? JSON.stringify(r, null, 2) : clean(r.text));
      return EXIT.done;
    }
    case 'stop': {
      need(1, '<thread>');
      const r = await call('stop', { thread: rest[0] });
      if (!json) console.log(r.waited ? 'Stopped waiting.' : r.stopped ? 'Stopped.' : 'It was not working.');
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
      later();
      await call('run', { automation: rest.join(' ') });
      if (!json) console.log('Started.');
      return EXIT.done;
    }
    case 'help':
      console.log(help(rest[0]));
      return EXIT.done;
    default: {
      const atKeys = !!keyboard() && !!process.stdout.isTTY;
      // Line by line, nothing redrawn: for a screen reader, or a terminal that can do no more.
      const lines = !!opt.plain || !!process.env.KIP_PLAIN || process.env.TERM === 'dumb';
      // Anything else is something to do: quoted, so a mistyped command is not sent to an AI.
      if (cmd && cmd !== '-' && !opt.print && !opt.continue && !opt.resume && (pos.length === 1 || !atKeys) && !/\s/.test(cmd.trim())) throw wrong(`Unknown command: ${cmd}.${meant(cmd, Object.keys(COMMANDS)) || ' Try kip help.'} To ask an AI, put it in quotes: kip "${pos.join(' ')} …"`);
      // "kip stauts 1a2b3c4d": a thread's id after it says a command was meant.
      if (atKeys && !opt.print && pos.length === 2 && IS_ID.test(rest[0]) && near(cmd, Object.keys(COMMANDS))) throw wrong(`Unknown command: ${cmd}.${meant(cmd, Object.keys(COMMANDS))}`);
      // These are for one answer: the chat has its own ways (/mode, @file).
      const single = opt.print || opt.timeout || opt.output !== 'text' || opt.file || opt.append || opt['max-cost'] || opt['prompt-file'] || pos.includes('-');
      if (atKeys && !single) {
        await ready();
        if (lines && !cmd) return chat(opt);
        const code = lines ? null : await person(opt, pos.join(' ').trim());
        if (code !== null) return code;
        if (!cmd) return chat(opt);
      }
      const prompt = await promptOf(pos, opt);
      if (!prompt) {
        console.log(HELP);
        return EXIT.usage;
      }
      later();
      return once(opt, prompt);
    }
  }
}

// kip logs | head: whoever read it has had enough.
process.stdout.on('error', (e) => process.exit(e.code === 'EPIPE' ? EXIT.done : EXIT.failed));
main().then(
  // What is still on its way to a pipe goes out first.
  (code) => process.stdout.write('', () => process.exit(code)),
  (e) => {
    console.error(`kip: ${e.message}`);
    process.exit(typeof e.code === 'number' ? e.code : EXIT.failed);
  },
);
