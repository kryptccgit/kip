// Shared by build.mjs, check.mjs and validate.mjs.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { TASKS } from './tasks.mjs';
import { GENERATORS } from './gen.mjs';

export const BENCH = dirname(fileURLToPath(import.meta.url));
export const FIXTURE = join(BENCH, 'fixture');
export const HIDDEN = join(BENCH, 'hidden');

export function findTask(id) {
  const task = TASKS.find((t) => t.id === id);
  if (!task) throw new Error(`unknown task ${id}; known: ${TASKS.map((t) => t.id).join(', ')}`);
  return task;
}

export function listFiles(root, sub = '') {
  const out = [];
  const here = join(root, sub);
  if (!existsSync(here)) return out;
  for (const entry of readdirSync(here, { withFileTypes: true })) {
    const rel = sub ? `${sub}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      out.push(...listFiles(root, rel));
    } else {
      out.push(rel);
    }
  }
  return out.sort();
}

function applyMutation(dir, m, label) {
  const path = join(dir, m.file);
  if (!existsSync(path)) throw new Error(`${label}: ${m.file} does not exist`);
  let text = readFileSync(path, 'utf8');
  if (m.from !== undefined) {
    const start = text.indexOf(m.from);
    if (start < 0 || text.indexOf(m.from, start + 1) >= 0) throw new Error(`${label}: "from" must occur once in ${m.file}: ${JSON.stringify(m.from)}`);
    const end = text.indexOf(m.to, start + m.from.length);
    if (end < 0) throw new Error(`${label}: "to" not found after "from" in ${m.file}: ${JSON.stringify(m.to)}`);
    text = text.slice(0, start) + m.replace + text.slice(end + m.to.length);
  } else if (m.all) {
    if (!text.includes(m.find)) throw new Error(`${label}: ${JSON.stringify(m.find)} not found in ${m.file}`);
    text = text.split(m.find).join(m.replace);
  } else {
    const at = text.indexOf(m.find);
    if (at < 0 || text.indexOf(m.find, at + 1) >= 0) throw new Error(`${label}: "find" must occur once in ${m.file}: ${JSON.stringify(m.find)}`);
    text = text.slice(0, at) + m.replace + text.slice(at + m.find.length);
  }
  writeFileSync(path, text);
}

function writeFile(dir, rel, content) {
  const path = join(dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

// Copies the fixture into `dest` and turns it into the task. `skip` lists
// mutation indexes to leave out (validate uses it for partial fixes).
export function materialize(task, dest, { skip = [] } = {}) {
  mkdirSync(dest, { recursive: true });
  if (readdirSync(dest).length > 0) throw new Error(`${dest} is not empty`);
  cpSync(FIXTURE, dest, { recursive: true });
  for (const rel of task.removes ?? []) rmSync(join(dest, rel), { force: true });
  for (const [rel, content] of Object.entries(task.writes ?? {})) writeFile(dest, rel, content);
  (task.mutations ?? []).forEach((m, i) => {
    if (!skip.includes(i)) applyMutation(dest, m, `${task.id} mutation ${i}`);
  });
  if (task.generate) {
    const { files } = GENERATORS[task.generate]();
    for (const [rel, content] of Object.entries(files)) writeFile(dest, rel, content);
  }
}

export function touchedFiles(task) {
  return [...new Set([...(task.removes ?? []), ...Object.keys(task.writes ?? {}), ...(task.mutations ?? []).map((m) => m.file)])];
}

// The reference solution: restore touched files from the fixture, add the
// solution's files, write the investigate answer.
export function applySolution(task, dir) {
  for (const rel of touchedFiles(task)) {
    const original = join(FIXTURE, rel);
    if (existsSync(original)) writeFile(dir, rel, readFileSync(original));
    else rmSync(join(dir, rel), { force: true });
  }
  for (const [rel, content] of Object.entries(task.solution?.files ?? {})) writeFile(dir, rel, content);
  if (task.generate) {
    const { answer } = GENERATORS[task.generate]();
    writeFile(dir, task.answer.file, JSON.stringify(answer, null, 2) + '\n');
  }
}

export function expectedAnswer(task) {
  return GENERATORS[task.generate]().answer;
}

// ---------------------------------------------------------------- test blocks

// Top-level test(...) / it(...) / describe(...) calls in a test file, as
// text. Strings, template literals, comments and backslash escapes are
// skipped when matching parentheses.
export function testBlocks(source) {
  const blocks = [];
  const starts = /(^|\n)[ \t]*(test|it|describe)\s*\(/g;
  let match;
  while ((match = starts.exec(source))) {
    const begin = match.index + match[1].length;
    const open = source.indexOf('(', begin);
    const close = matchParen(source, open);
    if (close < 0) break;
    blocks.push(source.slice(begin, close + 1));
    starts.lastIndex = close + 1;
  }
  return blocks;
}

function matchParen(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i += 1;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      i = skipString(text, i, ch);
    } else if (ch === '/' && text[i + 1] === '/') {
      i = text.indexOf('\n', i);
      if (i < 0) return -1;
    } else if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
      if (i <= 0) return -1;
    } else if (ch === '(' || ch === '{' || ch === '[') {
      depth += 1;
    } else if (ch === ')' || ch === '}' || ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function skipString(text, start, quote) {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === quote) return i;
    else if (quote !== '`' && text[i] === '\n') return i;
  }
  return text.length;
}

export function normalize(text, relax) {
  let out = text;
  if (relax === 'async') {
    out = out
      .replace(/\basync\s+/g, '')
      .replace(/\bawait\s+/g, '')
      .replace(/\bassert\.rejects\b/g, 'assert.throws')
      // `assert.throws(() => f(), E)` becomes `await assert.rejects(f(), E)` as often as it keeps the arrow: the same test.
      .replace(/\bassert\.throws\(\s*\(\)\s*=>\s*/g, 'assert.throws(');
  }
  return out.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- running tests

// Runs one test file in its own process (node:test runs in process when a
// file is started directly) and reads the TAP summary.
export function runTestFile(file, { cwd, env = {}, timeoutMs }) {
  const started = Date.now();
  const result = spawnSync(process.execPath, ['--test-reporter=tap', file], {
    cwd,
    env: { ...process.env, ...env, NODE_OPTIONS: '' },
    encoding: 'utf8',
    timeout: Math.max(1000, timeoutMs),
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  const out = result.stdout ?? '';
  const num = (name) => {
    const m = new RegExp(`^# ${name} (\\d+)$`, 'm').exec(out);
    return m ? Number(m[1]) : 0;
  };
  const failed = [...out.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1].trim());
  const timedOut = result.error?.code === 'ETIMEDOUT' || (result.signal && Date.now() - started >= timeoutMs);
  return {
    code: result.status,
    timedOut: Boolean(timedOut),
    tests: num('tests'),
    pass: num('pass'),
    fail: num('fail'),
    cancelled: num('cancelled'),
    skipped: num('skipped'),
    todo: num('todo'),
    failed,
    stderr: (result.stderr ?? '').trim(),
    ms: Date.now() - started,
  };
}

export function rel(from, to) {
  return relative(from, to).split(sep).join('/');
}

export { resolve, join, existsSync, readFileSync, statSync, rmSync };
