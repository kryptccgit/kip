import fs from 'node:fs';
import path from 'node:path';

// The usage scan's tasks (electron/scan.ts). Made by the app, the same every time, and checked by comparing files:
// nothing an agent wrote is ever run. So each one has exactly one right answer. Change what a task asks for or the
// files it works on, and raise TASKS_REV: results from before it no longer say anything about results after it.

// 3: a free model is measured by its own answers only (free.ts `only`); before, others answered for it.
export const TASKS_REV = 3;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number): string => String(n).padStart(3, '0');
const ITEMS = 230;
const TARGET = 141;

function catalog(): string {
  const out = ["'use strict';", '', '// Unit prices by item, in cents. One function an item.', ''];
  for (let i = 1; i <= ITEMS; i++) {
    out.push(`// Item ${pad(i)}.`, `function priceOf${pad(i)}(qty) {`, `  const unit = ${1000 + i};`, '  if (qty <= 0) return 0;', '  return unit * qty;', '}', '');
  }
  out.push('module.exports = {');
  for (let i = 1; i <= ITEMS; i++) out.push(`  priceOf${pad(i)},`);
  out.push('};', '');
  return out.join('\n');
}

function config(): Record<string, unknown> {
  const r = rng(7);
  const flags: Record<string, boolean> = {};
  for (const n of ['search', 'exports', 'darkMode', 'bulkEdit', 'audit', 'webhooks', 'drafts', 'mentions', 'archive', 'labels', 'reminders', 'offline', 'shortcuts', 'previews', 'digest', 'sso', 'twoFactor', 'apiKeys', 'importCsv', 'threads'])
    flags[n] = r() > 0.5;
  return {
    app: { name: 'ledger', port: 8080, region: 'eu-west', maintenance: false },
    network: { retries: 3, timeoutSeconds: 10, backoffMs: 250, keepAlive: true, proxy: null },
    storage: { driver: 'sqlite', path: './data/ledger.db', poolSize: 8, timeoutSeconds: 10 },
    logging: { level: 'info', retries: 3, rotateDays: 14, json: true },
    limits: { uploadMb: 25, perMinute: 120, burst: 30, sessions: 5 },
    mail: { host: 'smtp.example.test', port: 587, from: 'ledger@example.test', retries: 3 },
    features: flags,
  };
}

const TOPICS = ['Returns', 'Refunds', 'Exchanges', 'Cancellations', 'Repairs', 'Deliveries', 'Invoices', 'Renewals', 'Upgrades', 'Transfers'];
const GROUPS = ['private accounts', 'business accounts', 'resellers', 'schools', 'charities', 'trial accounts'];
const WORDS =
  'the order account request team agent notice period window form record copy letter review check answer step case rule policy office desk manager customer reply date week month file note list item part change update signed sent kept opened closed asked given needed written stored shared before after during within without unless until always never usually first then next also only every each same'.split(
    ' ',
  );
const ANSWER_TOPIC = 'Returns';
const ANSWER_GROUP = 'business accounts';

function handbook(): { text: string; answer: number } {
  const r = rng(41);
  const out = ['# Service handbook', '', 'How each kind of request is handled, by account type.', ''];
  let answer = 0;
  for (const topic of TOPICS) {
    for (const group of GROUPS) {
      const days = 3 + Math.floor(r() * 40);
      out.push(`## ${topic} for ${group}`, '');
      const lines: string[] = [];
      for (let l = 0; l < 15; l++) {
        const n = 9 + Math.floor(r() * 5);
        const ws: string[] = [];
        for (let w = 0; w < n; w++) ws.push(WORDS[Math.floor(r() * WORDS.length)]);
        const s = ws.join(' ');
        lines.push(`${s[0].toUpperCase()}${s.slice(1)}.`);
      }
      const noun = topic.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '');
      const mine = topic === ANSWER_TOPIC && group === ANSWER_GROUP;
      // The one line each section is asked about. No two sections share a number with the answer's.
      let d = days;
      if (mine) answer = d = 17;
      else if (d === 17) d = 18;
      lines.splice(6 + Math.floor(r() * 5), 0, `${group[0].toUpperCase()}${group.slice(1)} must give ${d} days of notice before a ${noun}.`);
      out.push(...lines, '');
    }
  }
  return { text: out.join('\n'), answer };
}

const norm = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+$/, '');
const read = (dir: string, name: string): string | null => {
  try {
    return fs.readFileSync(path.join(dir, name), 'utf8');
  } catch {
    return null;
  }
};

export interface Task {
  id: string;
  label: string;
  /** What it may read, by path in the scan's folder. */
  files: string[];
  /** What it writes that was not there: removed before each run. */
  makes?: string;
  prompt: string;
  /** Null when it passed, else why not, in a few words. */
  check(dir: string): string | null;
}

const ONLY = 'Use the file tools only: run no commands, and make no other files. When it is done, say Done.';
/** Easy: one change or one fact each. Two of them are built around a long file. */
export const EASY: Task[] = [
  {
    id: 'config',
    label: 'Change two settings',
    files: ['settings.json'],
    prompt: `In settings.json, set network.retries to 5 and network.timeoutSeconds to 30. Change nothing else in the file. ${ONLY}`,
    check(dir) {
      const now = read(dir, 'settings.json');
      if (now === null) return 'settings.json is gone';
      let got: unknown;
      try {
        got = JSON.parse(now);
      } catch {
        return 'settings.json no longer parses';
      }
      const want = config() as { network: Record<string, unknown> };
      want.network.retries = 5;
      want.network.timeoutSeconds = 30;
      return JSON.stringify(got) === JSON.stringify(want) ? null : 'the file is not what was asked for';
    },
  },
  {
    id: 'longfile',
    label: 'One change in a long file',
    files: ['catalog.js'],
    prompt: `In catalog.js, the unit price in priceOf${pad(TARGET)} must be ${2000 + TARGET}, not ${1000 + TARGET}. Change only that one number. ${ONLY}`,
    check(dir) {
      const now = read(dir, 'catalog.js');
      if (now === null) return 'catalog.js is gone';
      const want = catalog().replace(`const unit = ${1000 + TARGET};`, `const unit = ${2000 + TARGET};`);
      return norm(now) === norm(want) ? null : 'the file is not what was asked for';
    },
  },
  {
    id: 'lookup',
    label: 'Find one fact in a long document',
    files: ['handbook.md'],
    makes: 'answer.txt',
    prompt: `According to handbook.md, how many days of notice must ${ANSWER_GROUP} give before a return? Write just the number into a new file named answer.txt. Change nothing else. Use the file tools only: run no commands. When it is done, say Done.`,
    check(dir) {
      const a = read(dir, 'answer.txt');
      if (a === null) return 'no answer.txt';
      if (norm(read(dir, 'handbook.md') ?? '') !== norm(handbook().text)) return 'it changed the handbook';
      return /^\s*17(\s*days)?\.?\s*$/i.test(a) ? null : 'the wrong answer';
    },
  },
];

// ── The harder three ──
// Several files read together, and one slip is a fail. What they cannot show: design, taste, a real code base.

/** A rename across files that has to stop at the right places. The name asked about stands as @@. */
const RENAME: Record<string, string> = {
  'shop/orders.js': `'use strict';

function @@(lines) {
  let sum = 0;
  for (const l of lines) sum += l.cents * l.qty;
  return sum;
}

function openOrders(orders) {
  return orders.filter((o) => !o.closed && @@(o.lines) > 0);
}

module.exports = { @@, openOrders };
`,
  'shop/cart.js': `'use strict';

const { @@ } = require('./orders');

function cartSummary(cart) {
  const cents = @@(cart.lines);
  return { cents, free: cents >= 5000, label: 'calcTotal' };
}

module.exports = { cartSummary };
`,
  'shop/invoice.js': `'use strict';

const orders = require('./orders');

function invoice(order, taxPercent) {
  const net = orders.@@(order.lines);
  const tax = Math.round((net * taxPercent) / 100);
  return { net, tax, gross: net + tax };
}

module.exports = { invoice };
`,
  'shop/stats.js': `'use strict';

const { @@: totalOf } = require('./orders');

function calcTotals(orders) {
  return orders.map((o) => totalOf(o.lines));
}

function biggest(orders) {
  return Math.max(0, ...calcTotals(orders));
}

module.exports = { calcTotals, biggest };
`,
  'shop/points.js': `'use strict';

// Loyalty points have a sum of their own, with the same name as the one in orders.js.
function calcTotal(entries) {
  return entries.reduce((n, e) => n + e.points, 0);
}

function level(entries) {
  return calcTotal(entries) >= 1000 ? 'gold' : 'plain';
}

module.exports = { level };
`,
  'shop/index.js': `'use strict';

const { @@, openOrders } = require('./orders');
const { cartSummary } = require('./cart');
const { invoice } = require('./invoice');
const { calcTotals, biggest } = require('./stats');
const { level } = require('./points');

function report(orders) {
  const open = openOrders(orders);
  return { count: open.length, cents: open.reduce((n, o) => n + @@(o.lines), 0), top: biggest(open) };
}

module.exports = { @@, calcTotals, cartSummary, invoice, level, report };
`,
};
const named = (name: string): Record<string, string> => Object.fromEntries(Object.entries(RENAME).map(([f, t]) => [f, t.replaceAll('@@', name)]));

/** One figure to work out by reading four files. Built from these numbers, so the answer below can't drift from the files. */
const QUOTE = { sku: 'B-204', unit: 1465, qty: 37, tier: 8, member: 3, cap: 12, freeFrom: 48_300, ship: 1250, handling: 35 };
function quoteFiles(): Record<string, string> {
  const r = rng(23);
  const skus: string[] = [];
  for (const l of ['A', 'B', 'C']) for (let i = 1; i <= 16; i++) skus.push(`${l}-${200 + i}`);
  return {
    'quote/prices.js': `'use strict';\n\n// Unit prices in cents.\nmodule.exports = {\n${skus.map((s) => `  '${s}': ${s === QUOTE.sku ? QUOTE.unit : 900 + Math.floor(r() * 1600)},`).join('\n')}\n};\n`,
    'quote/discounts.js': `'use strict';

// Percent off by quantity: the first row the quantity reaches.
const ROWS = [
  { from: 50, off: 10 },
  { from: 25, off: ${QUOTE.tier} },
  { from: 10, off: 5 },
];

function percentOff(qty, member) {
  const row = ROWS.find((x) => qty >= x.from);
  const off = row ? row.off : 0;
  return member ? Math.min(off + ${QUOTE.member}, ${QUOTE.cap}) : off;
}

module.exports = { percentOff };
`,
    'quote/shipping.js': `'use strict';

const REGIONS = {
  south: { ship: 950, freeFrom: 40000 },
  north: { ship: ${QUOTE.ship}, freeFrom: ${QUOTE.freeFrom} },
  islands: { ship: 2900, freeFrom: 90000 },
};

function shipping(region, goodsCents, qty) {
  const r = REGIONS[region];
  const handling = Math.ceil(qty / 10) * ${QUOTE.handling};
  return (goodsCents >= r.freeFrom ? 0 : r.ship) + handling;
}

module.exports = { shipping };
`,
    'quote/quote.js': `'use strict';

const prices = require('./prices');
const { percentOff } = require('./discounts');
const { shipping } = require('./shipping');

/** Down to a multiple of five cents. */
const toFive = (cents) => Math.floor(cents / 5) * 5;

function quote({ sku, qty, region, member }) {
  const list = prices[sku] * qty;
  const goods = toFive((list * (100 - percentOff(qty, member))) / 100);
  return goods + shipping(region, goods, qty);
}

module.exports = { quote };
`,
  };
}
/** The same sums, done here. tests/tune.test.ts runs the files above and checks that they agree. */
export function quoteAnswer(): number {
  const off = Math.min(QUOTE.tier + QUOTE.member, QUOTE.cap);
  const goods = Math.floor((QUOTE.unit * QUOTE.qty * (100 - off)) / 100 / 5) * 5;
  return goods + (goods >= QUOTE.freeFrom ? 0 : QUOTE.ship) + Math.ceil(QUOTE.qty / 10) * QUOTE.handling;
}

/** Forty written rules and the code for them, one of which says something else at its limit. */
const WRONG_RULE = 27;
function ruleFiles(): Record<string, string> {
  const r = rng(61);
  const kinds = [
    { says: (n: number) => `${n} or more`, op: '>=' },
    { says: (n: number) => `more than ${n}`, op: '>' },
    { says: (n: number) => `fewer than ${n}`, op: '<' },
    { says: (n: number) => `${n} or fewer`, op: '<=' },
  ];
  const what = ['items in a parcel', 'open orders', 'days since the last login', 'failed payments', 'returns in a month', 'team members', 'unread notices', 'saved addresses'];
  const does = ['needs approval', 'is held for a check', 'gets the short form', 'goes to the second desk', 'is listed in the report'];
  const md = ['# Rules', ''];
  const js = ["'use strict';", '', '// One function a rule in rules.md: true when the rule applies.', ''];
  for (let i = 1; i <= 40; i++) {
    const wrong = i === WRONG_RULE;
    const k = wrong ? kinds[0] : kinds[Math.floor(r() * kinds.length)];
    const n = 3 + Math.floor(r() * 60);
    md.push(`${i}. An account with ${k.says(n)} ${what[Math.floor(r() * what.length)]} ${does[Math.floor(r() * does.length)]}.`);
    js.push(`function rule${i}(count) {`, `  return count ${wrong ? '>' : k.op} ${n};`, '}', '');
  }
  js.push(`module.exports = { ${Array.from({ length: 40 }, (_, i) => `rule${i + 1}`).join(', ')} };`, '');
  return { 'rules/rules.md': `${md.join('\n')}\n`, 'rules/rules.js': js.join('\n') };
}

const answered = (dir: string, name: string, want: number, given: Record<string, string>): string | null => {
  const a = read(dir, name);
  if (a === null) return `no ${name}`;
  for (const [f, t] of Object.entries(given)) if (norm(read(dir, f) ?? '') !== norm(t)) return `it changed ${f}`;
  return a.trim().replace(/\.$/, '') === String(want) ? null : 'the wrong answer';
};
const READ_ONLY = 'Change nothing else. Use the file tools only: run no commands. When it is done, say Done.';

export const HARDER: Task[] = [
  {
    id: 'rename',
    label: 'Rename across files',
    files: Object.keys(RENAME),
    prompt: `In the folder shop, rename the function calcTotal that orders.js defines to orderTotal, everywhere it is defined, imported, exported, read or called. Leave everything that is not that function as it is: other functions, comments, and any text in quotes. ${ONLY}`,
    check(dir) {
      for (const [f, t] of Object.entries(named('orderTotal'))) if (norm(read(dir, f) ?? '') !== norm(t)) return `${f} is not what was asked for`;
      return null;
    },
  },
  {
    id: 'trace',
    label: 'Work out one figure from four files',
    files: ['quote/quote.js', 'quote/prices.js', 'quote/discounts.js', 'quote/shipping.js'],
    makes: 'quote/answer.txt',
    prompt: `In the folder quote, read the code and work out what quote({ sku: '${QUOTE.sku}', qty: ${QUOTE.qty}, region: 'north', member: true }) returns. Write just that number into a new file quote/answer.txt. ${READ_ONLY}`,
    check: (dir) => answered(dir, 'quote/answer.txt', quoteAnswer(), quoteFiles()),
  },
  {
    id: 'audit',
    label: 'Find the one rule the code gets wrong',
    files: ['rules/rules.md', 'rules/rules.js'],
    makes: 'rules/answer.txt',
    prompt: `rules/rules.md lists 40 rules, and rules/rules.js has one function for each. Exactly one function does not do what its rule says. Write just the number of that rule into a new file rules/answer.txt. ${READ_ONLY}`,
    check: (dir) => answered(dir, 'rules/answer.txt', WRONG_RULE, ruleFiles()),
  },
];

/** Not a task: the one turn that warms an arm's cache. Never checked, never compared. */
export const WARM: Task = { id: 'warm', label: 'Warming the cache', files: [], prompt: 'Reply with the single word ready. Use no tools.', check: () => null };

let made: Record<string, string> | null = null;
const FILES = (): Record<string, string> =>
  (made ??= { 'settings.json': `${JSON.stringify(config(), null, 2)}\n`, 'catalog.js': catalog(), 'handbook.md': handbook().text, ...named('calcTotal'), ...quoteFiles(), ...ruleFiles() });

/** Put these tasks' files in the scan's folder as they are meant to be, and take away what an earlier run made. */
export function lay(dir: string, tasks: Task[]): void {
  for (const t of tasks) {
    for (const f of t.files) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), FILES()[f]);
    }
    if (t.makes) fs.rmSync(path.join(dir, t.makes), { force: true });
  }
}

/**
 * About how many tokens a task's files add to the conversation, read whole and read as an outline, the length of the
 * longest in lines, and the calls it takes. The easy ones are measured on Sonnet 5.5 on 2026-12-18 (what each run
 * wrote to the cache), because numbered lines of code and digits cost far more tokens than their length suggests. The
 * harder ones are worked out from their length and have not been measured.
 */
const SIZES: Record<string, { whole: number; outlined: number; calls: number }> = {
  config: { whole: 1500, outlined: 1500, calls: 4 },
  longfile: { whole: 27_000, outlined: 2800, calls: 4 },
  lookup: { whole: 28_000, outlined: 4200, calls: 4 },
};
const HARDER_CALLS: Record<string, number> = { rename: 9, trace: 6, audit: 5 };
export function sizeOf(t: Task): { whole: number; outlined: number; lines: number; calls: number } {
  const texts = t.files.map((f) => FILES()[f]);
  const guess = Math.round(texts.join('').length / 2.5);
  return { ...(SIZES[t.id] ?? { whole: guess, outlined: guess, calls: HARDER_CALLS[t.id] ?? 6 }), lines: Math.max(0, ...texts.map((x) => x.split('\n').length)) };
}
