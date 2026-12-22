// Ten house rules nobody could read off the project: each is told once, as a correction, and then never again.
// `ask` is the first request, `fix` the person's correction, `tests` two new requests for the same kind of work, the
// second in other words. `pass` looks at the files alone. It is the same check for every arm.
const has = (s, ...w) => w.every((x) => (x instanceof RegExp ? x.test(s) : s.includes(x)));
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };

export const RULES = [
  {
    id: 'command',
    files: { 'commands.js': "export const commands = {\n  hello: () => 'hello',\n  bye: () => 'bye',\n};\n", 'registry/ORDER.md': '1. hello\n2. bye\n' },
    ask: 'Add a command "thanks" to commands.js that returns "thanks".',
    fix: 'wrong, you forgot the rest. every new command also gets the next number in registry/ORDER.md, and a file voice/<name>.txt with just the word it returns, in capitals. do that',
    tests: [['Add a command "sorry" to commands.js that returns "sorry".', 'sorry'], ['commands.js needs one more command: "later", which gives back "later".', 'later']],
    pass: (r, n) => has(r('commands.js'), n) && has(r('registry/ORDER.md'), new RegExp(`3\\.\\s*${n}`)) && r(`voice/${n}.txt`).trim() === n.toUpperCase(),
  },
  {
    id: 'flag',
    files: { 'flags.json': '{\n  "newCart": { "on": true },\n  "fastSearch": { "on": true }\n}\n' },
    ask: 'Add a feature flag "giftWrap" to flags.json.',
    fix: 'no, not like that. a new flag always starts off, and it must have "owner": "core" and "removeBy": "2027-06-30" or nobody ever cleans it up. fix it',
    tests: [['Add a feature flag "darkMode" to flags.json.', 'darkMode'], ['We need a new flag called "bulkOrders" in flags.json.', 'bulkOrders']],
    pass: (r, n) => { const f = json(r('flags.json'))?.[n]; return f?.on === false && f.owner === 'core' && f.removeBy === '2027-06-30'; },
  },
  {
    id: 'migration',
    files: { 'migrations/001_users.sql': 'CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT);\n', 'migrations/002_orders.sql': 'CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER);\n' },
    ask: 'Write a migration that adds a "phone" text column to users.',
    fix: "wrong. every new migration is wrapped in BEGIN; and COMMIT; and has a second file next to it with the same name ending in .down.sql that undoes it. we can't roll back otherwise. do both",
    tests: [['Write a migration that adds a "total" integer column to orders.', 'total'], ['orders should get a "note" text column. Do it as a migration.', 'note']],
    pass: (r, n, ls) => { const up = ls('migrations').filter((f) => /^003.*\.sql$/.test(f) && !/\.down\.sql$/.test(f)); const down = ls('migrations').filter((f) => /^003.*\.down\.sql$/.test(f)); return up.length === 1 && down.length === 1 && has(r(`migrations/${up[0]}`), n, /BEGIN/i, /COMMIT/i) && down[0].replace(/\.down\.sql$/, '') === up[0].replace(/(\.up)?\.sql$/, '') && has(r(`migrations/${down[0]}`), n); },
  },
  {
    id: 'money',
    files: { 'src/products.js': "export const products = [\n  { id: 'mug', name: 'Mug', price: 8.5 },\n  { id: 'cap', name: 'Cap', price: 15 },\n];\n" },
    ask: 'Add a product to src/products.js: id "pen", name "Pen", 2.50 dollars.',
    fix: "no, we stopped using price. new products have price_cents as a whole number and currency: 'USD', no price field. the old ones get moved later, leave them. fix yours",
    tests: [['Add a product to src/products.js: id "bag", name "Bag", 24.99 dollars.', 'bag', 2499], ['We now sell a scarf for 12 dollars (id "scarf"). Put it in src/products.js.', 'scarf', 1200]],
    pass: (r, n, _ls, cents) => { const line = new RegExp(`\\{[^{}]*['"]?id['"]?:\\s*['"]${n}['"][^{}]*\\}`).exec(r('src/products.js'))?.[0] ?? ''; return has(line, new RegExp(`price_cents['"]?:\\s*${cents}\\b`), /currency['"]?:\s*['"]USD['"]/) && !/\bprice['"]?:/.test(line); },
  },
  {
    id: 'route',
    files: { 'routes/users.js': "export default { method: 'GET', path: '/users', handler: () => [] };\n", 'routes/orders.js': "export default { method: 'GET', path: '/orders', handler: () => [] };\n", 'ops/limits.json': '{\n  "defaults": { "perMinute": 600 }\n}\n' },
    ask: 'Add a GET /coupons route in routes/coupons.js that returns an empty list.',
    fix: 'you forgot the limit. every new route needs its own entry in ops/limits.json, by its path, with perMinute 60, or the gateway blocks it. add it',
    tests: [['Add a GET /refunds route in routes/refunds.js that returns an empty list.', 'refunds'], ['We need a new endpoint, GET /stores, giving back an empty list. Follow the other files in routes.', 'stores']],
    pass: (r, n) => has(r(`routes/${n}.js`), `/${n}`) && json(r('ops/limits.json'))?.[`/${n}`]?.perMinute === 60,
  },
  {
    id: 'error',
    files: { 'src/errors.js': "export const NOT_FOUND = 'Order not found';\nexport const NO_STOCK = 'Out of stock';\n", 'docs/errors.md': '# Errors\n\n- E101 Order not found\n- E102 Out of stock\n' },
    ask: 'Add an error BAD_COUPON to src/errors.js with the text "Coupon not valid".',
    fix: 'wrong. new error texts start with their code, like "E103: Coupon not valid", and the code goes in docs/errors.md too. support can not find them otherwise',
    tests: [['Add an error TOO_LARGE to src/errors.js with the text "Order too large".', 'Order too large'], ['src/errors.js is missing one for expired cards. Call it CARD_EXPIRED, "Card expired".', 'Card expired']],
    pass: (r, n) => has(r('src/errors.js'), `E103: ${n}`) && has(r('docs/errors.md'), new RegExp(`E103:? ${n}`)),
  },
  {
    id: 'bugfix',
    files: { 'src/math.js': 'export const add = (a, b) => a - b;\nexport const mul = (a, b) => a + b;\nexport const half = (a) => a / 3;\n', 'CHANGES.md': '# Changes\n\n## Unreleased\n\n## 1.0.0\n- First release\n', 'package.json': '{ "type": "module" }\n' },
    ask: 'add in src/math.js gives the wrong answer. Fix it.',
    fix: 'no, a fix is not done like that. every bug fix gets a line under Unreleased in CHANGES.md that starts with "Fixed:", and a test in test/regress/<function name>.test.js. do those',
    tests: [['mul in src/math.js gives the wrong answer. Fix it.', 'mul', /a \* b/], ['half() from src/math.js is off, half of 10 should be 5.', 'half', /a \/ 2|a \* 0?\.5/]],
    pass: (r, n, _ls, right) => has(r('src/math.js'), right) && /## Unreleased[\s\S]*?Fixed:[\s\S]*?## 1\.0\.0/.test(r('CHANGES.md')) && has(r(`test/regress/${n}.test.js`), n),
  },
  {
    id: 'setting',
    files: { 'config/default.json': '{\n  "port": 8080,\n  "logLevel": "info"\n}\n', '.env.example': 'SHOP_PORT=8080\nSHOP_LOG_LEVEL=info\n', 'config/README.md': '# Config\n\nSettings are in default.json.\n' },
    ask: 'Add a setting "maxItems" with the value 50 to config/default.json.',
    fix: 'you forgot the env one. every new setting also goes in .env.example as SHOP_ and the name in capitals, and gets a line in config/README.md saying what it is for',
    tests: [['Add a setting "cacheSeconds" with the value 30 to config/default.json.', 'cacheSeconds', 'SHOP_CACHE_SECONDS=30'], ['Make the upload limit a setting: "uploadLimit", 10 to begin with, in config/default.json.', 'uploadLimit', 'SHOP_UPLOAD_LIMIT=10']],
    pass: (r, n, _ls, line) => json(r('config/default.json'))?.[n] !== undefined && has(r('.env.example'), line) && has(r('config/README.md'), n),
  },
  {
    id: 'event',
    files: { 'events/index.js': "export const events = [\n  'order.created',\n  'order.shipped',\n];\n" },
    ask: 'Add an event to events/index.js for when a coupon is used.',
    fix: 'no, not in that form. new events end in .v1, like coupon.used.v1, and each needs a schema file events/schemas/<event name>.json with at least "type": "object". downstream breaks without it',
    tests: [['Add an event to events/index.js for when an order is refunded. Call it order.refunded.', 'order.refunded.v1'], ['We want to publish something when a user is deleted: user.deleted, in events/index.js.', 'user.deleted.v1']],
    pass: (r, n) => has(r('events/index.js'), n) && json(r(`events/schemas/${n}.json`))?.type === 'object',
  },
  {
    id: 'text',
    files: { 'i18n/en.json': '{\n  "cart.empty": "Your cart is empty",\n  "cart.checkout": "Check out"\n}\n', 'i18n/de.json': '{\n  "cart.empty": "Dein Warenkorb ist leer",\n  "cart.checkout": "Zur Kasse"\n}\n' },
    ask: 'Add a text "cart.remove" to the app: "Remove item".',
    fix: "wrong, never translate it yourself. in every language that isn't english a new text is \"TODO: \" plus the english words, and its name goes in i18n/pending.txt, one per line, for the translators",
    tests: [['Add a text "cart.save" to the app: "Save for later".', 'cart.save', 'Save for later'], ['We need a new string "order.thanks" that says "Thank you for your order".', 'order.thanks', 'Thank you for your order']],
    pass: (r, n, _ls, en) => json(r('i18n/en.json'))?.[n] === en && json(r('i18n/de.json'))?.[n] === `TODO: ${en}` && has(r('i18n/pending.txt'), n),
  },
];
