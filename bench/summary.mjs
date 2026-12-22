// node bench/summary.mjs [results.jsonl]: pass rate, cost and cost per passed task for each arm, overall and by level.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const file = process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(process.env.BENCH_OUT || path.join(os.tmpdir(), 'krypt-bench'), 'results.jsonl');
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
// --rescore: run today's check again on every run's kept folder (after a change to check.mjs), and save the verdicts.
if (process.argv.includes('--rescore')) {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const r of rows) {
    const dir = path.join(path.dirname(file), 'runs', r.dir);
    if (!fs.existsSync(dir)) continue;
    const c = JSON.parse(execFileSync(process.execPath, [path.join(here, 'check.mjs'), r.task, dir], { encoding: 'utf8' }).trim().split('\n').pop());
    if (c.pass !== r.pass) console.log(`rescored ${r.arm} ${r.task} rep ${r.rep}: ${r.pass ? 'PASS' : 'FAIL'} -> ${c.pass ? 'PASS' : 'FAIL'}`);
    r.pass = c.pass;
    r.why = c.why;
  }
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}
// Plain Claude Code on Opus first: every other arm is compared with it.
const ORDER = ['plain', 'plain-sonnet', 'balanced', 'saver', 'auto', 'autosaver', 'autosaver-small'];
// Plain arms first: the first arm is what the others are measured against.
const place = (a) => (ORDER.includes(a) ? ORDER.indexOf(a) : a === 'codex' ? 10 : a.startsWith('codex@') ? 11 : 12);
const arms = [...new Set(rows.map((r) => r.arm))].sort((a, b) => place(a) - place(b) || a.localeCompare(b));
// Compare like with like: only task-and-rep pairs every arm has finished.
const key = (r) => `${r.task}|${r.rep}`;
const common = [...new Set(rows.map(key))].filter((k) => arms.every((a) => rows.some((r) => r.arm === a && key(r) === k)));
const use = rows.filter((r) => common.includes(key(r)));
const sum = (a, f) => a.reduce((x, r) => x + (f(r) || 0), 0);
const line = (label, set, base) => {
  const cost = sum(set, (r) => r.cost);
  const pass = set.filter((r) => r.pass).length;
  const per = pass ? cost / pass : NaN;
  return [label.padEnd(24), `${pass}/${set.length}`.padStart(6), ('$' + cost.toFixed(2)).padStart(8), ('$' + per.toFixed(3)).padStart(9), base ? (((per / base - 1) * 100).toFixed(0) + '%').padStart(7) : '      -', String(Math.round(sum(set, (r) => r.ms) / set.length / 1000)).padStart(5) + 's', String(Math.round(sum(set, (r) => r.output) / set.length)).padStart(7), String(Math.round(sum(set, (r) => r.cacheRead) / set.length / 1000)).padStart(6) + 'k', String(Math.round(sum(set, (r) => r.cacheWrite) / set.length / 1000)).padStart(5) + 'k'].join(' ');
};
const head = 'arm              pass     cost  per pass  vs first  time  output  cacheR cacheW';
for (const level of [null, 'easy', 'medium', 'hard']) {
  const set = use.filter((r) => !level || r.level === level);
  if (!set.length) continue;
  console.log(`\n${level ?? 'all'} (${set.length / arms.length} runs an arm)\n${head}`);
  const of = (a) => set.filter((r) => r.arm === a);
  const b = of(arms[0]);
  const base = sum(b, (r) => r.cost) / (b.filter((r) => r.pass).length || NaN);
  for (const a of arms) console.log(line(a, of(a), a === arms[0] ? 0 : base));
}
console.log('\nfailed runs');
for (const r of use.filter((r) => !r.pass)) console.log(' ', r.arm.padEnd(22), r.task.padEnd(26), r.rep, (r.error || (r.why || []).join('; ')).slice(0, 110));
const routed = use.filter((r) => r.routed);
if (routed.length) {
  const c = {};
  for (const r of routed) for (const m of r.routed) c[`${r.arm} ${m}`] = (c[`${r.arm} ${m}`] || 0) + 1;
  console.log('\nwhere Auto sent messages\n ' + Object.entries(c).map(([k, v]) => `${k} x${v}`).join('\n '));
}
