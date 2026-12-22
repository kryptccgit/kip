// node bench/validate.mjs [task id ...]
// 1. The pristine fixture passes every visible and every hidden test, and the
//    block extractor sees as many tests as node runs.
// 2. Per task: the fresh build fails check.mjs (the task is real), the visible
//    tests fail on it only where the task says so, undoing one bug of a
//    two-bug task still fails, and the reference solution passes.
// Exits non-zero when anything is off.
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { TASKS } from './tasks.mjs';
import { BENCH, FIXTURE, HIDDEN, materialize, applySolution, listFiles, testBlocks, runTestFile, join, readFileSync, rmSync } from './lib.mjs';

const only = process.argv.slice(2);
const tasks = only.length ? TASKS.filter((t) => only.includes(t.id)) : TASKS;
const problems = [];
const scratch = mkdtempSync(join(tmpdir(), 'parcel-validate-'));

// ---------------------------------------------------------------- pristine
function pristine() {
  for (const rel of listFiles(FIXTURE, 'test').filter((f) => /\.test\.js$/.test(f))) {
    const run = runTestFile(join(FIXTURE, rel), { cwd: FIXTURE, timeoutMs: 120000 });
    if (run.fail || run.code !== 0) problems.push(`pristine visible ${rel} fails: ${run.failed.join(' | ') || run.stderr.slice(0, 200)}`);
    const blocks = testBlocks(readFileSync(join(FIXTURE, rel), 'utf8')).length;
    if (blocks !== run.tests) problems.push(`block extractor sees ${blocks} tests in ${rel}, node ran ${run.tests}`);
  }
  for (const file of readdirSync(HIDDEN).filter((f) => f.endsWith('.test.mjs'))) {
    const run = runTestFile(join(HIDDEN, file), { cwd: FIXTURE, env: { PARCEL_ROOT: FIXTURE }, timeoutMs: 120000 });
    if (run.fail || run.code !== 0 || run.tests === 0) problems.push(`pristine hidden ${file} fails: ${run.failed.join(' | ') || run.stderr.slice(0, 300)}`);
  }
}

// ---------------------------------------------------------------- per task
function check(id, dir) {
  return new Promise((resolveCheck) => {
    const child = spawn(process.execPath, [join(BENCH, 'check.mjs'), id, dir], { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => {
      const lines = out.trim().split('\n');
      try {
        if (lines.length !== 1 || code !== 0) throw new Error('bad output');
        resolveCheck(JSON.parse(lines[0]));
      } catch {
        resolveCheck({ pass: false, why: [`check.mjs misbehaved (exit ${code}): ${out.slice(0, 200)} ${err.slice(0, 300)}`], broken: true });
      }
    });
  });
}

async function validateTask(task) {
  const row = { id: task.id, level: task.level, kind: task.kind, failsBefore: '?', passesAfter: '?', visible: '-', partial: '-', notes: [] };
  const dir = join(scratch, task.id);
  materialize(task, dir);
  const before = await check(task.id, dir);
  row.failsBefore = before.pass ? 'NO' : before.broken ? 'BROKEN' : 'yes';
  if (before.pass || before.broken) row.notes.push(...before.why);
  const visibleFailed = before.why.some((w) => w.startsWith('visible '));
  row.visible = visibleFailed === Boolean(task.visibleFails) ? (visibleFailed ? 'fails' : 'passes') : `WRONG(${visibleFailed ? 'fails' : 'passes'})`;
  if (visibleFailed !== Boolean(task.visibleFails)) row.notes.push(...before.why.filter((w) => w.startsWith('visible ')));

  if (task.partial) {
    const results = [];
    for (const [n, group] of task.partial.entries()) {
      const pdir = join(scratch, `${task.id}-partial-${n}`);
      materialize(task, pdir, { skip: group });
      const partial = await check(task.id, pdir);
      results.push(partial.pass ? 'PASSES' : 'fails');
      if (partial.pass) row.notes.push(`fixing only mutation group ${group} already passes`);
    }
    row.partial = results.join('/');
  }

  applySolution(task, dir);
  const after = await check(task.id, dir);
  row.passesAfter = after.pass ? 'yes' : 'NO';
  if (!after.pass) row.notes.push(...after.why);
  row.ok = row.failsBefore === 'yes' && row.passesAfter === 'yes' && !row.visible.startsWith('WRONG') && !row.partial.includes('PASSES');
  return row;
}

async function pool(items, size, work) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}

const started = Date.now();
if (only.length === 0) pristine();
const rows = await pool(tasks, Math.max(2, Math.min(6, Math.floor(cpus().length / 2))), async (task) => {
  try {
    return await validateTask(task);
  } catch (error) {
    return { id: task.id, level: task.level, kind: task.kind, failsBefore: 'ERR', passesAfter: 'ERR', visible: '-', partial: '-', notes: [error.message], ok: false };
  }
});

const head = ['id', 'level', 'kind', 'fails-before', 'passes-after', 'visible-on-build', 'partial-fix'];
const table = rows.map((r) => [r.id, r.level, r.kind, r.failsBefore, r.passesAfter, r.visible, r.partial]);
const widths = head.map((h, i) => Math.max(h.length, ...table.map((r) => String(r[i]).length)));
const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join('  ').trimEnd();
console.log(line(head));
console.log(widths.map((w) => '-'.repeat(w)).join('  '));
for (const r of table) console.log(line(r));
for (const r of rows) for (const note of r.notes) problems.push(`${r.id}: ${note}`);
for (const r of rows) if (!r.ok && r.notes.length === 0) problems.push(`${r.id}: row is wrong`);

console.log(`\n${rows.filter((r) => r.ok).length}/${rows.length} tasks ok, ${((Date.now() - started) / 1000).toFixed(0)} s`);
if (problems.length) {
  console.log('\nproblems:');
  for (const p of problems) console.log(`  - ${p}`);
}
rmSync(scratch, { recursive: true, force: true });
process.exit(problems.length ? 1 : 0);
