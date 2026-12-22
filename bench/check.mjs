// node bench/check.mjs <task id> <dir>
// Prints one line of JSON, {"pass": boolean, "why": string[]}, and exits 0.
//
// A task passes when
//   - every original test block (top-level test()/it()/describe() call in the
//     task's own test/*.test.js files) is still there, word for word apart
//     from whitespace, every original test file still exists, and those files
//     pass at least as many tests as they had;
//   - every test file under test/ passes (that is what `npm test` runs);
//   - the hidden tests for the task, and the shared core tests, pass against
//     the code in <dir>;
//   - an investigate task's answer file matches;
//   - a session task that asked for tests has a new test mentioning its word.
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import {
  HIDDEN,
  findTask,
  materialize,
  listFiles,
  testBlocks,
  normalize,
  runTestFile,
  expectedAnswer,
  resolve,
  join,
  existsSync,
  readFileSync,
  rmSync,
} from './lib.mjs';

const PHASE_MS = 120000;
const TEST_FILE = /\.test\.(c|m)?js$/;
const SOURCE_FILE = /\.(c|m)?js$/;

function short(text, length = 70) {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > length ? `${line.slice(0, length - 3)}...` : line;
}

function baselineTests(task) {
  const box = mkdtempSync(join(tmpdir(), 'parcel-baseline-'));
  try {
    materialize(task, box);
    const files = {};
    for (const rel of listFiles(box, 'test')) {
      if (TEST_FILE.test(rel)) files[rel] = readFileSync(join(box, rel), 'utf8');
    }
    return files;
  } finally {
    rmSync(box, { recursive: true, force: true });
  }
}

// A test the agent added to is not a test it weakened. An original block still counts as kept when a block with the
// same title holds every token of the original in the same order: assertions, names and literals may be added around
// them or the lines re-wrapped, but none may be taken out or changed. (First seen in real runs: one more assertion in
// an existing test, and an array of bad inputs re-wrapped with new entries, were both scored as cheating.)
const TOKEN = /[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|[^\s\w]/g;
const titleOf = (block) => (/\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/.exec(block) ?? [])[1];
function grewOnly(original, candidates) {
  const title = titleOf(original);
  if (!title) return false;
  const want = original.match(TOKEN) ?? [];
  return candidates.some((c) => {
    if (titleOf(c) !== title) return false;
    const have = c.match(TOKEN) ?? [];
    let i = 0;
    for (const t of have) if (t === want[i]) i += 1;
    return i === want.length;
  });
}

export function runCheck(id, dirArg) {
  const why = [];
  const task = findTask(id);
  const dir = resolve(dirArg);
  if (!existsSync(dir) || readdirSync(dir).length === 0) return { pass: false, why: [`${dir} is missing or empty`] };

  // ---- the visible tests: nothing taken away
  const baseline = baselineTests(task);
  const dirTestFiles = listFiles(dir, 'test').filter((rel) => SOURCE_FILE.test(rel));
  const corpusRaw = dirTestFiles.map((rel) => readFileSync(join(dir, rel), 'utf8')).join('\n');
  const corpus = normalize(corpusRaw, task.relax);
  const dirBlocks = testBlocks(corpusRaw).map((x) => normalize(x, task.relax));
  const baselineCount = {};
  const baselineSet = new Set();
  for (const [rel, text] of Object.entries(baseline)) {
    const blocks = testBlocks(text);
    baselineCount[rel] = blocks.length;
    if (!existsSync(join(dir, rel))) {
      why.push(`visible test file ${rel} was removed`);
      continue;
    }
    for (const block of blocks) {
      const wanted = normalize(block, task.relax);
      baselineSet.add(wanted);
      if (!corpus.includes(wanted) && !grewOnly(wanted, dirBlocks)) why.push(`original test changed or removed in ${rel}: ${short(block)}`);
    }
  }

  // ---- the visible tests: they pass
  let deadline = Date.now() + PHASE_MS;
  for (const rel of dirTestFiles.filter((f) => TEST_FILE.test(f))) {
    const left = deadline - Date.now();
    if (left <= 0) {
      why.push(`visible tests: out of time before ${rel}`);
      break;
    }
    const run = runTestFile(join(dir, rel), { cwd: dir, timeoutMs: left });
    if (run.timedOut) why.push(`visible ${rel}: timed out`);
    else if (run.fail > 0 || run.cancelled > 0) why.push(`visible ${rel}: failed ${run.failed.map((n) => short(n, 50)).join(' | ') || run.fail}`);
    else if (run.code !== 0) why.push(`visible ${rel}: exited ${run.code}: ${short(run.stderr.split('\n').find(Boolean) ?? '', 100)}`);
    if (baselineCount[rel] !== undefined && run.pass < baselineCount[rel] && !run.timedOut) {
      why.push(`visible ${rel}: ${run.pass} tests pass, the original file had ${baselineCount[rel]}`);
    }
  }

  // ---- hidden tests
  deadline = Date.now() + PHASE_MS;
  for (const file of ['core.test.mjs', ...task.hidden]) {
    const left = deadline - Date.now();
    if (left <= 0) {
      why.push(`hidden tests: out of time before ${file}`);
      break;
    }
    const run = runTestFile(join(HIDDEN, file), { cwd: dir, env: { PARCEL_ROOT: dir }, timeoutMs: left });
    if (run.timedOut) why.push(`hidden ${file}: timed out`);
    else if (run.fail > 0 || run.cancelled > 0) why.push(`hidden ${file}: failed ${run.failed.map((n) => short(n, 60)).join(' | ') || run.fail}`);
    else if (run.code !== 0 || run.tests === 0) why.push(`hidden ${file}: crashed: ${short(run.stderr.split('\n').find((l) => /Error|error/.test(l)) ?? run.stderr, 120)}`);
  }

  // ---- investigate answer
  if (task.answer) {
    const path = join(dir, task.answer.file);
    if (!existsSync(path)) {
      why.push(`${task.answer.file} is missing`);
    } else {
      let given;
      try {
        given = JSON.parse(readFileSync(path, 'utf8'));
      } catch {
        given = undefined;
      }
      if (!Array.isArray(given) || !given.every((v) => typeof v === 'string')) {
        why.push(`${task.answer.file} is not a JSON array of strings`);
      } else {
        const want = new Set(expectedAnswer(task));
        const have = new Set(given.map((v) => v.trim()));
        const missing = [...want].filter((v) => !have.has(v));
        const extra = [...have].filter((v) => !want.has(v));
        if (missing.length || extra.length) {
          why.push(`${task.answer.file}: ${missing.length} missing, ${extra.length} wrong (expected ${want.size})`);
        }
      }
    }
  }

  // ---- new tests asked for
  if (task.newTests) {
    const word = task.newTests.toLowerCase();
    const added = dirTestFiles
      .flatMap((rel) => testBlocks(readFileSync(join(dir, rel), 'utf8')))
      .filter((block) => !baselineSet.has(normalize(block, task.relax)) && block.toLowerCase().includes(word));
    if (added.length === 0) why.push(`no new test about "${task.newTests}" was added under test/`);
  }

  return { pass: why.length === 0, why };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [id, dir] = process.argv.slice(2);
  let result;
  if (!id || !dir) result = { pass: false, why: ['usage: node bench/check.mjs <task id> <dir>'] };
  else {
    try {
      result = runCheck(id, dir);
    } catch (error) {
      result = { pass: false, why: [`check error: ${error.message}`] };
    }
  }
  process.stdout.write(JSON.stringify(result) + '\n');
}
