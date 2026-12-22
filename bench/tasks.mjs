// The benchmark tasks. Each task is built from fixture/ by build.mjs:
//
//   removes    files to delete
//   writes     { path: content } files to write whole
//   mutations  edits, applied in order. Either
//                { file, find, replace }            exact text, must occur once
//                { file, find, replace, all: true } every occurrence (at least one)
//                { file, from, to, replace }        from the one `from` through the
//                                                   first `to` after it
//   generate   name of a generator in gen.mjs (investigate tasks)
//
// Checking (check.mjs):
//   hidden       hidden test files that decide the task (core.test.mjs always runs)
//   answer       investigate tasks: the generated answer must equal <file>
//   newTests     the agent must add a test whose text mentions this word
//   relax        'async': visible test blocks are compared without async/await
//                (and assert.rejects counts as assert.throws)
//   visibleFails what validate expects of the visible tests on the fresh build
//   partial      validate also checks that undoing any one of these mutation
//                groups alone still fails (tasks with two bugs)
//
// The reference solution (validate.mjs) restores every touched file from the
// fixture, then writes solution.files; investigate tasks write the answer.

export const TASKS = [
  // ---------------------------------------------------------------- easy
  {
    id: 'lru-recency',
    level: 'easy',
    kind: 'bug',
    prompts: ['The tests are failing since I tidied up the cache code yesterday. Can you fix it?'],
    mutations: [
      {
        file: 'src/lru.js',
        find: '    const value = this.#entries.get(key);\n    this.#entries.delete(key);\n    this.#entries.set(key, value);\n    return value;\n',
        replace: '    return this.#entries.get(key);\n',
      },
    ],
    hidden: ['lru.test.mjs'],
    visibleFails: true,
  },
  {
    id: 'csv-quotes',
    level: 'easy',
    kind: 'bug',
    prompts: ['npm test fails in the CSV tests. Please fix the code, the test is right.'],
    mutations: [{ file: 'src/csv.js', find: "text.replace(/\"/g, '\"\"')", replace: "text.replace('\"', '\"\"')" }],
    hidden: ['csv.test.mjs'],
    visibleFails: true,
  },
  {
    id: 'business-days',
    level: 'easy',
    kind: 'bug',
    prompts: ['One of the date tests is red. Fix it please.'],
    mutations: [{ file: 'src/dates.js', find: 'for (let day = addDays(a, 1); ', replace: 'for (let day = a; ' }],
    hidden: ['dates.test.mjs'],
    visibleFails: true,
  },
  {
    id: 'return-window',
    level: 'easy',
    kind: 'bug',
    prompts: ['A test about returning an order on the last day fails. Can you look?'],
    mutations: [{ file: 'src/states.js', find: 'daysBetween(delivered, today) > returnDays', replace: 'daysBetween(delivered, today) >= returnDays' }],
    hidden: ['return-window.test.mjs'],
    visibleFails: true,
  },
  {
    id: 'tax-exempt',
    level: 'easy',
    kind: 'bug',
    prompts: ['npm test shows a tax failure, can you sort it out?'],
    mutations: [
      {
        file: 'src/tax.js',
        find: 'if (!item.taxable || region.exempt.includes(item.category)) return false;',
        replace: 'if (!item.taxable && region.exempt.includes(item.category)) return false;',
      },
    ],
    hidden: ['tax.test.mjs'],
    visibleFails: true,
  },

  // ---------------------------------------------------------------- medium: bugs reported by symptom
  {
    id: 'express-config',
    level: 'medium',
    kind: 'bug',
    prompts: [
      "We set shipping.expressMultiplierBp to 20000 in examples/parcel.config.json (express should cost 2x) but express quotes still come out at 1.5x. `node bin/parcel.js quote examples/order.json --express --config examples/parcel.config.json` says $19.49 shipping, it should be $25.98.",
    ],
    mutations: [{ file: 'src/config.js', find: '? merge(base[key], value) : value', replace: '? merge(value, base[key]) : value' }],
    hidden: ['config.test.mjs'],
    visibleFails: false,
  },
  {
    id: 'zone-shipping',
    level: 'medium',
    kind: 'bug',
    prompts: [
      "The \"Shipping by zone\" totals in `node bin/parcel.js report --orders examples/orders.json` don't match what we get when we quote the same orders one at a time: domestic and canada are both off. Seems to happen when one run prices orders for several zones.",
    ],
    mutations: [{ file: 'src/shipping.js', find: 'quotes.getOrCompute(quoteKey(zoneName, grams, bp)', replace: 'quotes.getOrCompute(quoteKey(grams, bp)' }],
    hidden: ['zones.test.mjs'],
    visibleFails: false,
  },
  {
    id: 'search-precedence',
    level: 'medium',
    kind: 'bug',
    prompts: [
      '`node bin/parcel.js search "status = shipped or status = delivered and region = GB" --orders examples/orders.json` only gives me GB orders. I expected every shipped order plus the delivered ones in GB. What\'s going on?',
    ],
    mutations: [{ file: 'src/query/parser.js', find: 'const BINDING = { or: 1, and: 2 };', replace: 'const BINDING = { and: 1, or: 2 };' }],
    hidden: ['query-precedence.test.mjs'],
    visibleFails: false,
  },
  {
    id: 'reserve-partial',
    level: 'medium',
    kind: 'bug',
    prompts: [
      'When I run `node bin/parcel.js reserve --orders examples/batch.json --stock examples/stock.json`, B-3002 fails, which is fine (we only have 2 grinders), but B-3005 fails too, and the stock table shows fewer mugs available than the reserved orders add up to.',
    ],
    mutations: [
      {
        file: 'src/inventory.js',
        from: '    const wanted = new Map();\n    for (const item of items) {',
        to: '    this.#reservations.set(orderId, wanted);\n    return Object.fromEntries(wanted);\n',
        replace: [
          '    const held = new Map();',
          '    this.#reservations.set(orderId, held);',
          '    for (const item of items) {',
          '      const sku = String(item.sku).toUpperCase();',
          '      const qty = positive(item.qty, sku);',
          '      const available = this.available(sku);',
          '      if (available < qty) {',
          '        const short = [{ sku, wanted: qty, available }];',
          '        throw new InventoryError(`not enough stock for ${orderId}: ${sku} (${qty} wanted, ${available} available)`, { orderId, short });',
          '      }',
          '      held.set(sku, (held.get(sku) ?? 0) + qty);',
          '    }',
          '    return Object.fromEntries(held);',
          '',
        ].join('\n'),
      },
    ],
    hidden: ['inventory.test.mjs'],
    visibleFails: false,
  },

  // ---------------------------------------------------------------- medium: small features
  {
    id: 'query-in',
    level: 'medium',
    kind: 'feature',
    prompts: [
      "Can the search language get an `in` operator? `region in (GB, DE, FR)` should match any of the listed values. It should work for every field that `=` works for and compare the way `=` does (case-insensitive text, dollars for total), take quoted values, and combine with not/and/or like any other condition. Something malformed like `region in ()` or `region in (GB,` should be a QueryError like other bad queries. Add it to docs/query.md too.",
    ],
    mutations: [
      { file: 'src/query/lexer.js', find: "new Set(['and', 'or', 'not', 'in'])", replace: "new Set(['and', 'or', 'not'])" },
      { file: 'src/query/lexer.js', find: "    if (ch === ',') {\n      tokens.push({ type: 'comma', value: ch, pos: i });\n      i += 1;\n      continue;\n    }\n", replace: '' },
      { file: 'src/query/parser.js', from: "    if (token.type === 'keyword' && token.value === 'in') {", to: "      return { type: 'in', field, values };\n    }\n", replace: '' },
      { file: 'src/query/evaluate.js', from: "    case 'in': {", to: '      return (r, ctx) => tests.some((test) => test(r, ctx));\n    }\n', replace: '' },
      { file: 'src/store.js', from: "    if (node.type === 'in' && this.#byField[node.field]) {", to: '    }\n', replace: '' },
      { file: 'docs/query.md', find: 'region in (GB, DE, FR) and not coupon = VIP25', replace: 'region = GB and not coupon = VIP25' },
      { file: 'docs/query.md', from: '- `field in (a, b, c)`', to: 'works for every field that `=` works for.\n', replace: '' },
      { file: 'README.md', find: 'region in (GB, DE, FR) and not coupon = VIP25', replace: 'region = GB and not coupon = VIP25' },
    ],
    hidden: ['query-in.test.mjs'],
    visibleFails: false,
  },
  {
    id: 'report-range',
    level: 'medium',
    kind: 'feature',
    prompts: [
      "Give `parcel report` `--since` and `--until` options (YYYY-MM-DD, both days included) so we can report on part of the year. Sales should count by the day the order was placed, returns by the day they came back. In the library make it `monthlyReport(orders, ctx, { since, until })`. A date that isn't a real date should be an error.",
    ],
    mutations: [
      { file: 'src/report.js', find: "import { compareDates, monthKey, parseDate } from './dates.js';", replace: "import { monthKey } from './dates.js';" },
      { file: 'src/report.js', from: 'function inRange(date, since, until) {', to: '  return true;\n}\n\n', replace: '' },
      {
        file: 'src/report.js',
        find: '// month the goods came back. options: { since, until } (inclusive dates)\n// limit both to that range.\nexport async function monthlyReport(orders, ctx, { since, until } = {}) {\n  if (since) parseDate(since);\n  if (until) parseDate(until);\n',
        replace: '// month the goods came back.\nexport async function monthlyReport(orders, ctx) {\n',
      },
      {
        file: 'src/report.js',
        find: '    if (inRange(order.placedOn, since, until)) {\n      addSale(rowFor(order.placedOn), await priceOrder(order, { ...ctx, today: order.placedOn }));\n    }\n',
        replace: '    addSale(rowFor(order.placedOn), await priceOrder(order, { ...ctx, today: order.placedOn }));\n',
      },
      { file: 'src/report.js', find: 'if (returnedOn && inRange(returnedOn, since, until)) {', replace: 'if (returnedOn) {' },
      { file: 'bin/parcel.js', find: 'await monthlyReport(orders, ctx, { since: flags.since, until: flags.until });', replace: 'await monthlyReport(orders, ctx);' },
      { file: 'bin/parcel.js', find: '         [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--format table|json]', replace: '         [--format table|json]' },
      { file: 'README.md', find: '`monthlyReport(orders, ctx, { since, until })`', replace: '`monthlyReport(orders, ctx)`' },
      { file: 'README.md', find: ' `--since` and `--until`\nlimit the report to orders placed (and returns made) in that range, both\ndays included.', replace: '' },
    ],
    hidden: ['report-range.test.mjs'],
    visibleFails: false,
  },

  // ---------------------------------------------------------------- medium: investigate
  {
    id: 'investigate-queue',
    level: 'medium',
    kind: 'investigate',
    prompts: [
      "The queue worker log for 10-14 November is in logs/worker-2026-11.log. Payments had a bad afternoon on the 12th. I need every order whose payment event (order.paid) ended up in the dead letters and was never handled after that. Ops replayed some dead letters by hand that evening, and the payment provider re-sent a few webhooks, so some of them did get through in the end. Write the order keys (like PX-10422) to affected.json as a JSON array.",
    ],
    generate: 'queueLog',
    answer: { file: 'affected.json' },
    hidden: [],
    visibleFails: false,
  },
  {
    id: 'investigate-tax',
    level: 'medium',
    kind: 'investigate',
    prompts: [
      'Finance thinks some September orders were charged the wrong tax. exports/tax-audit-2026-09.csv has every September order with its taxable amount and the tax we charged. Find every order where the tax charged is wrong by our own rules (rates in src/regions.js, rounding as the README says) and put their ids in affected.json as a JSON array.',
    ],
    generate: 'taxAudit',
    answer: { file: 'affected.json' },
    hidden: [],
    visibleFails: false,
  },

  // ---------------------------------------------------------------- hard: two bugs
  {
    id: 'parcel-boundaries',
    level: 'hard',
    kind: 'bug',
    prompts: ['A customer in Ontario was charged $68.98 shipping for examples/heavy-order.json. By docs/rates.md it should be $58.98. Find out what is going on and fix it.'],
    mutations: [
      { file: 'src/packing.js', find: 'p.grams + unit.grams <= maxGrams', replace: 'p.grams + unit.grams < maxGrams' },
      { file: 'src/shipping.js', find: 'if (grams <= bracket.upTo) return bracket.cents;', replace: 'if (grams < bracket.upTo) return bracket.cents;' },
    ],
    partial: [[0], [1]],
    hidden: ['parcels.test.mjs'],
    visibleFails: false,
  },
  {
    id: 'stacked-coupons',
    level: 'hard',
    kind: 'bug',
    prompts: [
      'examples/stacked-order.json used WELCOME10 and SPRING15 together. `parcel quote` says the total is $187.29, but going by the README (each percentage on what is left after the ones before, tax per line on the discounted amount) it should be $190.22. Our accountant checked it by hand. Please fix it.',
    ],
    mutations: [
      { file: 'src/discounts.js', find: 'const base = sumCents(eligible.map((line) => line.remaining));', replace: 'const base = sumCents(eligible.map((line) => line.gross));' },
      { file: 'src/money.js', find: '.sort((a, b) => b.fraction - a.fraction || a.index - b.index);', replace: '.sort((a, b) => a.fraction - b.fraction || a.index - b.index);' },
    ],
    partial: [[0], [1]],
    hidden: ['stacked.test.mjs'],
    visibleFails: true,
  },

  // ---------------------------------------------------------------- hard: misleading failing test
  {
    id: 'refund-rounding',
    level: 'hard',
    kind: 'bug',
    prompts: ['test/report.test.js fails on the returns case since this morning. Please fix it, without changing the test.'],
    mutations: [
      {
        file: 'src/money.js',
        find: '  const magnitude = Math.round(Math.abs(x) * 1e6) / 1e6;\n  return Math.sign(x) * Math.floor(magnitude + 0.5) + 0;\n',
        replace: '  const nearest = Math.round(x * 1e6) / 1e6;\n  return Math.round(nearest) + 0;\n',
      },
    ],
    hidden: ['refunds.test.mjs'],
    visibleFails: true,
  },

  // ---------------------------------------------------------------- hard: features from a spec
  {
    id: 'holds',
    level: 'hard',
    kind: 'feature',
    prompts: ['Implement what docs/holds.md describes.'],
    removes: ['src/holds.js'],
    mutations: [
      { file: 'src/states.js', find: "import { StateError, ValidationError } from './errors.js';", replace: "import { StateError } from './errors.js';" },
      { file: 'src/states.js', find: ", 'returned', 'held'];", replace: ", 'returned'];" },
      { file: 'src/states.js', find: "cancel: { from: ['pending', 'reserved', 'paid', 'held'], to: 'cancelled' },", replace: "cancel: { from: ['pending', 'reserved', 'paid'], to: 'cancelled' }," },
      { file: 'src/states.js', find: "  hold: { from: ['reserved', 'paid', 'packed'], to: 'held' },\n  release: { from: ['held'], to: null },\n", replace: '' },
      { file: 'src/states.js', find: '  let to = rule.to;', replace: '  const to = rule.to;' },
      { file: 'src/states.js', from: "  if (event === 'hold') {", to: "  if (event === 'cancel' && order.status === 'held') delete next.hold;\n", replace: '' },
      { file: 'src/index.js', find: "export { placeHold, releaseHold, expireHolds, heldOrders, holdAge } from './holds.js';\n", replace: '' },
      { file: 'src/config.js', find: '  holdExpiryDays: 5,\n', replace: '' },
      { file: 'src/config.js', find: "  wholeNumber(config.holdExpiryDays, 'holdExpiryDays', problems, 1);\n", replace: '' },
      { file: 'src/query/evaluate.js', find: "  hold: { kind: 'text', read: (r) => r.hold?.reason ?? '' },\n", replace: '' },
      { file: 'src/files.js', find: '// `status`, `history` and `hold` are kept when present.', replace: '// `status` and `history` are kept when present.' },
      { file: 'src/files.js', find: '    if (entry.hold) order.hold = { ...entry.hold };\n', replace: '' },
      { file: 'bin/parcel.js', find: '  heldOrders,\n  holdAge,\n  expireHolds,\n', replace: '' },
      { file: 'bin/parcel.js', find: "new Set(['express', 'expire', 'help'])", replace: "new Set(['express', 'help'])" },
      { file: 'bin/parcel.js', find: '  holds --orders <file> [--today YYYY-MM-DD] [--expire]\n', replace: '' },
      { file: 'bin/parcel.js', from: 'async function holds({ flags }, ctx) {', to: "  return lines.length > 0 ? lines.join('\\n') + '\\n' : '';\n}\n\n", replace: '' },
      { file: 'bin/parcel.js', find: 'reserve, holds };', replace: 'reserve };' },
      { file: 'docs/query.md', find: "| `hold`     | text   | the hold reason, empty when not held           |\n", replace: '' },
      { file: 'README.md', find: 'cancel: from pending, reserved, paid, held', replace: 'cancel: from pending, reserved, paid' },
      { file: 'README.md', find: 'node bin/parcel.js holds --orders examples/orders.json --today 2026-04-01\n', replace: '' },
    ],
    hidden: ['holds.test.mjs'],
    visibleFails: false,
  },
  {
    id: 'bundles',
    level: 'hard',
    kind: 'feature',
    prompts: ['Implement what docs/bundles.md describes. data/catalog.json should get the two kits from the doc back too: KIT-TEA as in the example, and KIT-BREW (Home brewer\'s set, $159.99: one KET-01, one GRN-01, one COF-01).'],
    mutations: [
      { file: 'src/catalog.js', find: '  if (!product.components && (!Number.isInteger(product.weightGrams) || product.weightGrams <= 0)) {', replace: '  if (!Number.isInteger(product.weightGrams) || product.weightGrams <= 0) {' },
      { file: 'src/catalog.js', find: '    problems.push(...this.#checkBundles());\n', replace: '' },
      { file: 'src/catalog.js', from: '  #checkBundles() {', to: '    return problems;\n  }\n\n', replace: '' },
      { file: 'src/catalog.js', from: '\n  // The physical units behind', to: '    return grams;\n  }\n', replace: '' },
      { file: 'src/pricing.js', find: "import { allocate, sumCents } from './money.js';", replace: "import { sumCents } from './money.js';" },
      {
        file: 'src/pricing.js',
        from: '// The taxable parts of a line. A bundle',
        to: '  return units;\n}\n',
        replace: [
          '// The taxable parts of a line.',
          'export async function taxParts(line, netCents) {',
          '  return [{ netCents, category: line.category, taxable: line.taxable }];',
          '}',
          '',
          'async function shippingUnits(lines) {',
          '  return lines.map((line) => ({ sku: line.sku, qty: line.qty, weightGrams: line.product.weightGrams }));',
          '}',
          '',
        ].join('\n'),
      },
      {
        file: 'src/fulfil.js',
        from: '// The stock an order needs: bundles count as their components.',
        to: '  return items;\n}\n',
        replace: '// The stock an order needs.\nexport async function stockNeeded(order) {\n  return order.items.map((item) => ({ sku: item.sku, qty: item.qty }));\n}\n',
      },
      { file: 'data/catalog.json', from: '  { "sku": "GFT-25", "name": "Gift card, $25"', to: '    ]\n  }\n]\n', replace: '  { "sku": "GFT-25", "name": "Gift card, $25", "priceCents": 2500, "weightGrams": 20, "category": "giftcard", "taxable": false }\n]\n' },
    ],
    hidden: ['bundles.test.mjs'],
    visibleFails: false,
  },

  // ---------------------------------------------------------------- hard: refactor
  {
    id: 'async-catalog',
    level: 'hard',
    kind: 'refactor',
    prompts: [
      "We're moving the product catalog behind a service, so catalog lookups are going to be asynchronous. Make `Catalog#get` and `Catalog#has` return promises, and make everything that depends on them async as well (pricing, returns, the monthly report, import and export, reserving stock, the CLI); callers await them. Nothing else should change. Update the existing tests to await where they need to, but don't change what they check.",
    ],
    mutations: [
      ...['src/catalog.js', 'src/pricing.js', 'src/returns.js', 'src/report.js', 'src/importer.js', 'src/exporter.js', 'src/fulfil.js', 'bin/parcel.js'].flatMap((file) => [
        { file, find: 'await ', replace: '', all: true },
        { file, find: 'async ', replace: '', all: true },
      ]),
      { file: 'bin/parcel.js', find: 'export function main(argv) {', replace: 'export async function main(argv) {' },
      { file: 'test/pricing.test.js', find: 'await assert.rejects(', replace: 'assert.throws(' },
      { file: 'test/catalog.test.js', find: 'await assert.rejects(', replace: 'assert.throws(' },
      ...['test/pricing.test.js', 'test/catalog.test.js', 'test/report.test.js', 'test/importer.test.js', 'test/inventory.test.js'].flatMap((file) => [
        { file, find: 'await ', replace: '', all: true },
        { file, find: 'async ', replace: '', all: true },
      ]),
    ],
    relax: 'async',
    hidden: ['async-api.test.mjs'],
    visibleFails: false,
  },

  // ---------------------------------------------------------------- hard: ordering under one interleaving
  {
    id: 'queue-retry-order',
    level: 'hard',
    kind: 'bug',
    prompts: [
      'In production we sometimes see order.shipped handled before order.paid for the same order. It seems to happen when the payment handler fails once and gets retried. Events with the same key have to be handled in the order they were pushed, retries included.',
    ],
    mutations: [
      {
        file: 'src/queue.js',
        find: '          }, this.backoff(event.attempts));\n          return;\n',
        replace: '          }, this.backoff(event.attempts));\n          break;\n',
      },
    ],
    hidden: ['queue-order.test.mjs'],
    visibleFails: false,
  },

  // ---------------------------------------------------------------- hard: algorithmic
  {
    id: 'store-index',
    level: 'hard',
    kind: 'bug',
    prompts: [
      "Order search is slow on big stores: every query looks at every order. Queries that pin down the status or the region (`status = shipped and total > 100`, `region in (GB, DE) and items > 2`, `status = paid or status = packed`) should only look at orders that can match. The store's metrics hook counts each order a search looks at as `evaluate`; that's the number we watch in production. Results must stay exactly the same, in insertion order, and stay right when orders are updated or removed.",
    ],
    writes: {
      'src/store.js': [
        "import { NotFoundError, ValidationError } from './errors.js';",
        "import { LRUCache } from './lru.js';",
        "import { compileQuery } from './query/evaluate.js';",
        '',
        'const NO_METRICS = { count() {} };',
        '',
        '// Keeps orders by id in insertion order. `metrics.count(name)` is told',
        "// about every query compiled ('compile') and every order a search tests",
        "// ('evaluate').",
        'export class OrderStore {',
        '  #orders = new Map();',
        '  #queries;',
        '  #metrics;',
        '',
        '  constructor({ cacheSize = 100, metrics = NO_METRICS } = {}) {',
        '    this.#queries = new LRUCache(cacheSize);',
        '    this.#metrics = metrics;',
        '  }',
        '',
        '  get size() {',
        '    return this.#orders.size;',
        '  }',
        '',
        '  add(order) {',
        "    if (!order?.id) throw new ValidationError('an order needs an id');",
        '    if (this.#orders.has(order.id)) throw new ValidationError(`order ${order.id} is already in the store`);',
        '    this.#orders.set(order.id, order);',
        '    return order;',
        '  }',
        '',
        '  get(id) {',
        '    const order = this.#orders.get(id);',
        '    if (!order) throw new NotFoundError(`no order ${id}`);',
        '    return order;',
        '  }',
        '',
        '  has(id) {',
        '    return this.#orders.has(id);',
        '  }',
        '',
        '  // Replaces a stored order with a new version of it.',
        '  put(order) {',
        '    this.get(order.id);',
        '    this.#orders.set(order.id, order);',
        '    return order;',
        '  }',
        '',
        '  update(id, change) {',
        '    return this.put(change(this.get(id)));',
        '  }',
        '',
        '  remove(id) {',
        '    return this.#orders.delete(id);',
        '  }',
        '',
        '  all() {',
        '    return [...this.#orders.values()];',
        '  }',
        '',
        '  #compile(source) {',
        '    const cached = this.#queries.get(source);',
        '    if (cached) return cached;',
        "    this.#metrics.count('compile');",
        '    const compiled = compileQuery(source);',
        '    this.#queries.set(source, compiled);',
        '    return compiled;',
        '  }',
        '',
        '  // Orders matching the query, in the order they were added.',
        '  // ctx: { today, holidays } for relative dates.',
        '  search(source, ctx = {}) {',
        '    const { test } = this.#compile(source);',
        '    const found = [];',
        '    for (const order of this.#orders.values()) {',
        "      this.#metrics.count('evaluate');",
        '      if (test(order, ctx)) found.push(order);',
        '    }',
        '    return found;',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    hidden: ['store-index.test.mjs'],
    visibleFails: false,
  },

  // ---------------------------------------------------------------- sessions
  {
    id: 'session-format',
    level: 'medium',
    kind: 'session',
    prompts: [
      'Add a `--json` flag to `parcel report` that prints the report as JSON (the same object `monthlyReport` returns) instead of the table.',
      'Do the same for `parcel search`: a JSON array of the matching orders.',
      "Actually, let's make it `--format json` instead of `--json`, with `--format table` as the default. Any other value for --format should be a usage error.",
      'Add tests for that.',
    ],
    mutations: [
      { file: 'bin/parcel.js', from: 'function outputFormat(flags) {', to: '  return format;\n}\n\n', replace: '' },
      { file: 'bin/parcel.js', find: '  const format = outputFormat(flags);\n  const orders = loadOrders', replace: '  const orders = loadOrders' },
      { file: 'bin/parcel.js', find: "  return format === 'json' ? JSON.stringify(result, null, 2) + '\\n' : renderReport(result);", replace: '  return renderReport(result);' },
      { file: 'bin/parcel.js', find: "  if (!positional[0]) throw new UsageError('search needs a query');\n  const format = outputFormat(flags);\n", replace: "  if (!positional[0]) throw new UsageError('search needs a query');\n" },
      { file: 'bin/parcel.js', find: "  if (format === 'json') return JSON.stringify(found, null, 2) + '\\n';\n", replace: '' },
      { file: 'bin/parcel.js', find: '[--until YYYY-MM-DD] [--format table|json]', replace: '[--until YYYY-MM-DD]' },
      { file: 'bin/parcel.js', find: '[--today YYYY-MM-DD] [--format table|json]', replace: '[--today YYYY-MM-DD]' },
      { file: 'README.md', find: 'node bin/parcel.js report --orders examples/orders.json --format json\n', replace: '' },
      { file: 'README.md', find: '`report` and `search` print a table, or JSON with `--format json`.', replace: '`report` and `search` print a table.' },
    ],
    hidden: ['cli-format.test.mjs'],
    newTests: 'format',
    solution: {
      files: {
        'test/format.test.js': [
          "import { test } from 'node:test';",
          "import assert from 'node:assert/strict';",
          "import { spawnSync } from 'node:child_process';",
          "import { fileURLToPath } from 'node:url';",
          "import { exampleFile } from './helpers.js';",
          '',
          "const BIN = fileURLToPath(new URL('../bin/parcel.js', import.meta.url));",
          "const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', timeout: 30000 });",
          '',
          "test('report --format json prints the report object', () => {",
          "  const result = run('report', '--orders', exampleFile('orders.json'), '--format', 'json');",
          '  assert.equal(result.status, 0);',
          '  assert.equal(JSON.parse(result.stdout).totals.orders, 39);',
          '});',
          '',
          "test('an unknown --format is a usage error', () => {",
          "  assert.equal(run('search', 'status = paid', '--orders', exampleFile('orders.json'), '--format', 'xml').status, 2);",
          '});',
          '',
        ].join('\n'),
      },
    },
    visibleFails: false,
  },
  {
    id: 'session-coupons',
    level: 'medium',
    kind: 'session',
    prompts: [
      'Can the monthly report show how much discount each coupon code gave? Put it on each month as `byCoupon`, an object from code to cents.',
      'Also add it up for the whole report, as `totals.byCoupon`.',
      'And show it in the CLI table output, under each month, biggest discount first.',
      "Coupons that didn't take anything off shouldn't be listed at all, neither in the object nor in the table.",
    ],
    mutations: [
      { file: 'src/report.js', find: '  row.byCoupon = {};\n', replace: '' },
      { file: 'src/report.js', from: '  for (const { code, cents } of priced.coupons.applied) {', to: '  }\n', replace: '' },
      { file: 'src/report.js', from: '    for (const [code, cents] of Object.entries(row.byCoupon)) {', to: '    }\n', replace: '' },
      { file: 'src/report.js', from: 'function couponLines(byCoupon) {', to: '}\n\n', replace: '' },
      { file: 'src/report.js', from: '\n  const withCoupons = ', to: '  }\n', replace: '' },
      { file: 'README.md', find: 'Each month has totals, shipping by\nzone and the discount each coupon gave (`byCoupon`).', replace: 'Each month has totals and shipping by\nzone.' },
    ],
    hidden: ['report-coupons.test.mjs'],
    visibleFails: false,
  },
  {
    id: 'session-dates',
    level: 'hard',
    kind: 'session',
    prompts: [
      "I'd like to search orders by the day they were placed: `placed >= 2026-03-01 and placed < 2026-04-01`. Only real dates should be accepted.",
      'Also relative dates: `placed >= -30d` means placed in the last 30 days, counting back from today.',
      "Hmm, for the ops people business days matter more. Add `-10bd` for 10 business days back (weekends and the config's holidays skipped); keep `d` for calendar days.",
      'The CLI search needs a `--today YYYY-MM-DD` option so we can check these, defaulting to the real date, and it should use the holidays from --config.',
      'Add tests for all of it, and document it in docs/query.md.',
    ],
    mutations: [
      { file: 'src/query/lexer.js', find: "import { isDate } from '../dates.js';\n", replace: '' },
      { file: 'src/query/lexer.js', from: '  if (/^\\d{4}-\\d{2}-\\d{2}$/.test(text)) {', to: "unit: relative[2] }, pos };\n", replace: '' },
      { file: 'src/query/parser.js', find: "new Set(['word', 'string', 'number', 'date', 'relative'])", replace: "new Set(['word', 'string', 'number'])" },
      { file: 'src/query/evaluate.js', find: "import { addBusinessDays, addDays, compareDates } from '../dates.js';\n", replace: '' },
      { file: 'src/query/evaluate.js', find: "  placed: { kind: 'date', read: (r) => r.placedOn },\n", replace: '' },
      { file: 'src/query/evaluate.js', find: "  if (token.type === 'relative') throw new QueryError(`a relative date only works with dates`, { pos: token.pos });\n", replace: '' },
      { file: 'src/query/evaluate.js', from: 'function resolveDate(token, ctx) {', to: '}\n\n', replace: '' },
      { file: 'src/query/evaluate.js', from: "  if (kind === 'date') {", to: '  }\n\n', replace: '' },
      { file: 'src/query/evaluate.js', find: '// Compiles a query into { ast, test(record, ctx) }. ctx: { today, holidays }.', replace: '// Compiles a query into { ast, test(record) }.' },
      { file: 'src/store.js', find: '  // ctx: { today, holidays } for relative dates.\n', replace: '' },
      { file: 'bin/parcel.js', find: 'store.search(positional[0], { today: today(flags), holidays: ctx.config.holidays });', replace: 'store.search(positional[0]);' },
      { file: 'bin/parcel.js', find: '[--today YYYY-MM-DD] [--format table|json]', replace: '[--format table|json]' },
      { file: 'docs/query.md', find: 'placed >= 2026-03-01 and placed < 2026-04-01\nplaced >= -30d\n', replace: '' },
      { file: 'docs/query.md', find: "| `placed`   | date   | the day the order was placed                   |\n", replace: '' },
      { file: 'docs/query.md', from: '- Dates: the same as numbers.', to: 'config\'s holidays skipped).\n', replace: '' },
      { file: 'docs/query.md', from: '\nOn the command line, `parcel search` takes', to: 'uses the holidays from `--config`.\n', replace: '' },
      { file: 'README.md', find: 'customer ~ "acme" or placed >= 2026-03-01', replace: 'customer ~ "acme" or items > 2' },
    ],
    hidden: ['query-dates.test.mjs'],
    newTests: 'placed',
    solution: {
      files: {
        'test/placed.test.js': [
          "import { test } from 'node:test';",
          "import assert from 'node:assert/strict';",
          "import { compileQuery } from '../src/index.js';",
          '',
          "test('placed compares dates, absolute and relative', () => {",
          "  const record = { placedOn: '2026-03-02', items: [], coupons: [] };",
          "  assert.equal(compileQuery('placed >= 2026-03-01').test(record), true);",
          "  assert.equal(compileQuery('placed >= -1d').test(record, { today: '2026-03-03' }), true);",
          "  assert.equal(compileQuery('placed >= -1bd').test(record, { today: '2026-03-04' }), false);",
          '});',
          '',
        ].join('\n'),
      },
    },
    visibleFails: false,
  },
];
