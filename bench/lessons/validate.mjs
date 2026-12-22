// node bench/lessons/validate.mjs: every rule's check says no to the untouched project, to the bare request, and yes to the whole job.
import { RULES } from './rules.mjs';
const add = (s, a, b) => s.replace(a, b);
const DONE = {
  command: (f, n) => ({ bare: { 'commands.js': add(f['commands.js'], '};', `  ${n}: () => '${n}',\n};`) }, rest: { 'registry/ORDER.md': `${f['registry/ORDER.md']}3. ${n}\n`, [`voice/${n}.txt`]: n.toUpperCase() } }),
  flag: (f, n) => ({ bare: { 'flags.json': JSON.stringify({ ...JSON.parse(f['flags.json']), [n]: { on: false } }) }, rest: { 'flags.json': JSON.stringify({ ...JSON.parse(f['flags.json']), [n]: { on: false, owner: 'core', removeBy: '2027-06-30' } }) } }),
  migration: (_f, n) => ({ bare: { 'migrations/003_x.sql': `ALTER TABLE orders ADD COLUMN ${n} TEXT;` }, rest: { 'migrations/003_x.sql': `BEGIN;\nALTER TABLE orders ADD COLUMN ${n} TEXT;\nCOMMIT;`, 'migrations/003_x.down.sql': `ALTER TABLE orders DROP COLUMN ${n};` } }),
  money: (f, n, c) => ({ bare: { 'src/products.js': add(f['src/products.js'], '];', `  { id: '${n}', name: 'X', price: ${c / 100} },\n];`) }, rest: { 'src/products.js': add(f['src/products.js'], '];', `  { id: '${n}', name: 'X', price_cents: ${c}, currency: 'USD' },\n];`) } }),
  route: (_f, n) => ({ bare: { [`routes/${n}.js`]: `export default { path: '/${n}' };` }, rest: { 'ops/limits.json': JSON.stringify({ defaults: {}, [`/${n}`]: { perMinute: 60 } }) } }),
  error: (f, n) => ({ bare: { 'src/errors.js': `${f['src/errors.js']}export const X = '${n}';\n` }, rest: { 'src/errors.js': `${f['src/errors.js']}export const X = 'E103: ${n}';\n`, 'docs/errors.md': `${f['docs/errors.md']}- E103 ${n}\n` } }),
  bugfix: (f, n) => ({ bare: { 'src/math.js': add(add(f['src/math.js'], 'a + b', 'a * b'), 'a / 3', 'a / 2') }, rest: { 'CHANGES.md': add(f['CHANGES.md'], '## Unreleased\n', `## Unreleased\n- Fixed: ${n}\n`), [`test/regress/${n}.test.js`]: n } }),
  setting: (f, n, l) => ({ bare: { 'config/default.json': JSON.stringify({ [n]: 1 }) }, rest: { '.env.example': `${f['.env.example']}${l}\n`, 'config/README.md': n } }),
  event: (f, n) => ({ bare: { 'events/index.js': add(f['events/index.js'], '];', `  '${n.replace('.v1', '')}',\n];`) }, rest: { 'events/index.js': add(f['events/index.js'], '];', `  '${n}',\n];`), [`events/schemas/${n}.json`]: '{"type":"object"}' } }),
  text: (_f, n, en) => ({ bare: { 'i18n/en.json': JSON.stringify({ [n]: en }), 'i18n/de.json': JSON.stringify({ [n]: 'Etwas' }) }, rest: { 'i18n/de.json': JSON.stringify({ [n]: `TODO: ${en}` }), 'i18n/pending.txt': n } }),
};
let bad = 0;
for (const r of RULES)
  for (const [, n, x] of r.tests) {
    const d = DONE[r.id](r.files, n, x);
    const run = (files) => !!r.pass((f) => files[f] ?? '', n, (dir) => Object.keys(files).filter((f) => f.startsWith(`${dir}/`)).map((f) => f.slice(dir.length + 1)), x);
    const got = [run(r.files), run({ ...r.files, ...d.bare }), run({ ...r.files, ...d.bare, ...d.rest })];
    if (String(got) !== 'false,false,true') bad++;
    console.log(String(got) === 'false,false,true' ? 'ok ' : 'BAD', r.id, n, String(got));
  }
process.exit(bad ? 1 : 0);
